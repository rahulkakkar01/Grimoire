"""Notes kept as files: one JSON file per note, plus library.json for the folder names."""

import json
import logging
import os
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, HTTPException
from fastapi import Path as UrlPath
from pydantic import BaseModel, Field

TRASH_DAYS = 30

log = logging.getLogger("grimoire")
router = APIRouter(prefix="/api")
lock = threading.Lock()

ID_PATTERN = r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"
NoteId = Annotated[str, UrlPath(pattern=ID_PATTERN)]
FolderName = Annotated[str, Field(min_length=1, max_length=60)]


class Content(BaseModel):
    doc: dict
    text: str
    rev: int  # the version this edit started from; 0 for a new note
    checked: list[str] | None = Field(default=None, max_length=50000)  # fingerprints of checked sentences


class Details(BaseModel):
    """Only the fields that are sent get changed."""

    name: str | None = Field(default=None, max_length=200)
    folder: FolderName | None = None
    book: Annotated[str, Field(pattern=ID_PATTERN)] | None = None
    tags: list[str] = Field(default=[], max_length=20)
    pinned: bool = False
    trashed: bool = False


class FolderChange(BaseModel):
    name: FolderName
    rename_to: FolderName | None = None


def home() -> Path:
    path = Path(os.getenv("GRIMOIRE_NOTES") or Path(__file__).resolve().parent.parent / "notes")
    path.mkdir(parents=True, exist_ok=True)
    return path


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def write_json(path: Path, value: dict) -> None:
    # Write beside the file, then swap, so a crash can't leave half a note.
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, path)


def note_path(note_id: str) -> Path:
    return home() / f"{note_id}.json"


def read_note(note_id: str) -> dict:
    try:
        return json.loads(note_path(note_id).read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise HTTPException(404, "This note no longer exists.")


def all_notes() -> list[dict]:
    notes = []
    for path in home().glob("*-*.json"):
        try:
            note = json.loads(path.read_text(encoding="utf-8"))
            note["id"], note["updated"]
        except (OSError, ValueError, KeyError, TypeError):
            log.exception("Skipping unreadable note %s", path.name)
            continue
        notes.append(note)
    return notes


def to_review(node: dict, found: set[str] | None = None) -> set[str]:
    """Ids of the checks in a note that are waiting for a decision."""
    found = set() if found is None else found
    for mark in node.get("marks") or []:
        check = (mark.get("attrs") or {}).get("check") if mark.get("type") == "factCheck" else None
        if check and check.get("verdict") != "correct":
            found.add(check.get("id"))
    for child in node.get("content") or []:
        to_review(child, found)
    return found


def preview(doc: dict) -> list[dict]:
    """The first few lines, so cards can show bullets as bullets."""
    lines: list[dict] = []

    def words(node: dict) -> str:
        return node.get("text") or "".join(" " if c.get("type") == "hardBreak" else words(c) for c in node.get("content") or [])

    def visit(node: dict, kind: str) -> None:
        for child in node.get("content") or []:
            if len(lines) == 7:
                return
            if child.get("type") in ("paragraph", "heading"):
                text = words(child).strip()
                if text:
                    lines.append({"kind": "heading" if child["type"] == "heading" else kind, "text": text[:160]})
            else:
                visit(child, "item" if child.get("type") == "listItem" else kind)

    visit(doc, "text")
    return lines


def summary(note: dict) -> dict:
    kept = {key: value for key, value in note.items() if key not in ("doc", "checked")}
    doc = note.get("doc") or {}
    return {"book": None} | kept | {"review": len(to_review(doc)), "preview": preview(doc)}


def read_folders() -> list[str]:
    try:
        return json.loads((home() / "library.json").read_text(encoding="utf-8"))["folders"]
    except FileNotFoundError:
        return []


def write_folders(folders: list[str]) -> None:
    write_json(home() / "library.json", {"folders": sorted(set(folders), key=str.casefold)})


@router.get("/notes")
def list_notes() -> dict:
    with lock:
        fresh = not (home() / "library.json").exists()
        limit = datetime.now(timezone.utc) - timedelta(days=TRASH_DAYS)
        kept = []
        for note in all_notes():
            if note.get("deleted") and datetime.fromisoformat(note["deleted"]) < limit:
                note_path(note["id"]).unlink(missing_ok=True)
            else:
                kept.append(summary(note))
        return {"fresh": fresh and not kept, "folders": read_folders(), "notes": kept}


@router.get("/notes/{note_id}")
def get_note(note_id: NoteId) -> dict:
    with lock:
        return read_note(note_id)


@router.put("/notes/{note_id}")
def save_note(note_id: NoteId, content: Content) -> dict:
    with lock:
        if note_path(note_id).exists():
            note = read_note(note_id)
        elif content.rev == 0:
            note = {"id": note_id, "rev": 0, "name": None, "folder": None, "tags": [], "pinned": False}
            note |= {"deleted": None, "created": now()}
        else:
            raise HTTPException(404, "This note no longer exists.")
        if note["rev"] != content.rev:
            raise HTTPException(409, "This note was changed somewhere else.")
        note |= {"doc": content.doc, "text": content.text, "rev": content.rev + 1, "updated": now()}
        if content.checked is not None:
            note["checked"] = content.checked
        write_json(note_path(note_id), note)
        if not (home() / "library.json").exists():
            write_folders([])
        return summary(note)


@router.patch("/notes/{note_id}")
def change_details(note_id: NoteId, details: Details) -> dict:
    changes = details.model_dump(exclude_unset=True)
    with lock:
        note = read_note(note_id)
        if "trashed" in changes:
            note["deleted"] = now() if changes.pop("trashed") else None
        if "tags" in changes:
            tags = [" ".join(tag.lstrip("#").split())[:40] for tag in changes["tags"]]
            changes["tags"] = [tag for tag in dict.fromkeys(tags) if tag]
        if "name" in changes:
            changes["name"] = (changes["name"] or "").strip() or None
        if changes.get("folder") and changes["folder"] not in read_folders():
            raise HTTPException(404, "That folder no longer exists.")
        if changes.get("book") and not (home() / "books" / f"{changes['book']}.json").exists():
            raise HTTPException(404, "That book was removed.")
        note |= changes
        write_json(note_path(note_id), note)
        return summary(note)


@router.delete("/notes/{note_id}", status_code=204)
def delete_forever(note_id: NoteId) -> None:
    with lock:
        if not read_note(note_id).get("deleted"):
            raise HTTPException(409, "Move the note to Trash first.")
        note_path(note_id).unlink()


@router.post("/folders")
def change_folder(change: FolderChange) -> dict:
    """Create a folder, or rename one when rename_to is given."""
    new = " ".join((change.rename_to or change.name).split())
    if not new:
        raise HTTPException(422, "Give the folder a name.")
    with lock:
        folders = read_folders()
        if new in folders and new != change.name:
            raise HTTPException(409, "There is already a folder with that name.")
        if change.rename_to:
            write_folders([f for f in folders if f != change.name] + [new])
            move_notes(change.name, new)
        else:
            write_folders([*folders, new])
    return list_notes()


@router.post("/folders/remove")
def remove_folder(change: FolderChange) -> dict:
    """Remove a folder. Its notes are kept, outside any folder."""
    with lock:
        write_folders([f for f in read_folders() if f != change.name])
        move_notes(change.name, None)
    return list_notes()


def move_notes(old: str, new: str | None) -> None:
    for note in all_notes():
        if note.get("folder") == old:
            write_json(note_path(note["id"]), note | {"folder": new})
