"""The books notes are about. Each has a small details file; an uploaded one also has its text and a cover."""

import json
import logging
import math
import re
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query
from fastapi import Path as UrlPath
from fastapi.responses import Response
from pydantic import BaseModel, Field, StringConstraints

import notes
from bookfile import BookFile, read_book

MAX_FILE = 100_000_000
PASSAGE = 1000  # characters
AROUND = 1500  # shown on each side when a reference is opened

log = logging.getLogger("grimoire")
router = APIRouter(prefix="/api/books")

BookId = Annotated[str, UrlPath(pattern=notes.ID_PATTERN)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Author = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class BookDetails(BaseModel):
    title: Name | None = None
    author: Author | None = None
    status: Literal["reading", "finished"] | None = None


class NewBook(BaseModel):
    title: Name
    author: Author = ""


@dataclass
class Passage:
    section: int
    start: int
    text: str
    label: str


# --- Files ---


def home() -> Path:
    path = notes.home() / "books"
    path.mkdir(exist_ok=True)
    return path


def text_path(book_id: str) -> Path:
    return home() / f"{book_id}.text.json"


def cover_path(book_id: str) -> Path:
    return home() / f"{book_id}.jpg"


def read_details(book_id: str) -> dict:
    try:
        return json.loads((home() / f"{book_id}.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise HTTPException(404, "This book was removed.")


def write_details(book: dict) -> dict:
    notes.write_json(home() / f"{book['id']}.json", book)
    return book


def shown(book: dict) -> dict:
    """With the reading state filled in. A book with a file can be used once the AI has read it."""
    state = {"ready": not book["kind"], "progress": None, "problem": None, "skipped": 0}
    return {key: value for key, value in (state | book).items() if key != "file"}


def new_book(title: str, author: str) -> dict:
    book = {"id": str(uuid4()), "title": title, "author": author, "status": "reading", "created": notes.now()}
    return book | {"kind": None, "cover": None}


def store_file(book: dict, file: BookFile) -> dict:
    sections = [{"label": s.label, "text": s.text} for s in file.sections]
    notes.write_json(text_path(book["id"]), {"sections": sections})
    if file.cover:
        cover_path(book["id"]).write_bytes(file.cover)
    # The cover's value changes with every upload, so browsers don't show an old one.
    version = uuid4().hex[:8]
    state = {"file": version, "ready": False, "progress": None, "problem": None, "skipped": 0}
    return write_details(book | state | {"kind": file.kind, "cover": version if file.cover else book["cover"]})


def add_file(data: bytes, filename: str, title: str, author: str, book_id: str | None) -> dict:
    file = read_book(data, filename)
    with notes.lock:
        if book_id:
            return shown(store_file(read_details(book_id), file))
        name = title.strip() or file.title or re.sub(r"[_\s]+", " ", Path(filename).stem).strip() or "Untitled book"
        return shown(store_file(new_book(name[:200], (author.strip() or file.author or "")[:200]), file))


# --- Finding passages ---

STOP_WORDS = frozenset(
    "a an and are as at be been but by did do does for from had has have he her him his i in into is it its me my no not "
    "of on or our she so than that the their them then there these they this to up was we were what when which who will "
    "with would you your".split()
)


def stem(word: str) -> str:
    """Just enough for "opened" to find "opening". Both sides are treated alike, so it needn't be a real word."""
    for ending in ("ing", "ies", "ed", "es", "ly", "s", "e", "y"):
        if word.endswith(ending) and len(word) - len(ending) >= 4:
            return word[: -len(ending)]
    return word


def terms(text: str) -> list[str]:
    return [stem(w) for w in re.findall(r"\w+", text.casefold()) if w not in STOP_WORDS]


class Index:
    """A book cut into passages, searchable by their words (BM25)."""

    def __init__(self, sections: list[dict]):
        self.passages = [p for i, section in enumerate(sections) for p in cut(i, section)]
        self.counts = [Counter(terms(p.text)) for p in self.passages]
        self.lengths = [sum(c.values()) for c in self.counts]
        self.average = sum(self.lengths) / max(len(self.lengths), 1) or 1
        self.places: dict[str, list[int]] = {}
        for i, count in enumerate(self.counts):
            for term in count:
                self.places.setdefault(term, []).append(i)

    def scores(self, text: str) -> Counter:
        found: Counter = Counter()
        for term in set(terms(text)):
            places = self.places.get(term, [])
            rarity = math.log(1 + (len(self.passages) - len(places) + 0.5) / (len(places) + 0.5))
            for i in places:
                often = self.counts[i][term]
                found[i] += rarity * often * 2.2 / (often + 1.2 * (0.25 + 0.75 * self.lengths[i] / self.average))
        return found

    def best(self, sentences: list[str], context: str, each: int) -> list[int]:
        """The best few passages for every sentence, in the order of the book."""
        nearby = self.scores(context[-400:])  # helps when a sentence only says "he" or "there"
        chosen: set[int] = set()
        for sentence in sentences:
            found = self.scores(sentence)
            for i in found:
                found[i] += 0.2 * nearby[i]
            chosen.update(i for i, _ in found.most_common(each))
        return sorted(chosen)


def cut(number: int, section: dict) -> list[Passage]:
    """Pieces of about PASSAGE characters that overlap a little, cut between words."""
    text, pieces, start = section["text"], [], 0
    while start < len(text):
        end = len(text)
        if end - start > PASSAGE * 1.3:
            window = text[start : start + PASSAGE]
            stop = max(window.rfind(". "), window.rfind("? "), window.rfind("! "))
            end = start + (stop + 2 if stop > PASSAGE / 2 else window.rfind(" ") + 1 or PASSAGE)
        label = section["label"] or f"{round(100 * start / len(text))}% in"
        pieces.append(Passage(number, start, text[start:end], label))
        if end == len(text):
            break
        back = text.rfind(" ", start, max(start + 1, end - PASSAGE // 6)) + 1
        start = back if back > start else end
    return pieces


@lru_cache(maxsize=4)
def load_index(path: str, changed: int) -> Index:
    return Index(json.loads(Path(path).read_text(encoding="utf-8"))["sections"])


def find_passages(book_id: str, sentences: list[str], context: str, hints: list[tuple[int, str]] = []) -> list[Passage]:
    """The best few passages for each sentence. Only these are sent to the AI."""
    path = text_path(book_id)
    index = load_index(str(path), path.stat().st_mtime_ns)
    found = index.best(sentences, context, 4 if len(sentences) == 1 else 3 if len(sentences) <= 3 else 2)
    chosen = set(found)
    # The AI's notes use other words than the book, so they can lead to pages the search alone would miss.
    for section, hint in hints:
        there = [i for i, p in enumerate(index.passages) if p.section == section]
        if there and not chosen & set(there):
            scores = index.scores(hint)
            chosen.add(max(there, key=lambda i: scores[i]))
    return [index.passages[i] for i in sorted(chosen)]


def find_quote(passage: Passage, quote: str) -> tuple[int, str] | None:
    """Where the quote really is, ignoring case, spacing and punctuation. None if it isn't there."""
    words = re.findall(r"\w+", quote)
    if len(words) < 3:
        return None
    match = re.search(r"\W+".join(map(re.escape, words)), passage.text, re.I)
    return (passage.start + match.start(), match.group(0)) if match else None


# --- Routes ---


@router.get("")
def list_books() -> list[dict]:
    with notes.lock:
        books = []
        for path in home().glob("*.json"):
            if path.name.endswith((".text.json", ".digest.json")):
                continue
            try:
                book = json.loads(path.read_text(encoding="utf-8"))
                book["id"], book["title"]
            except (OSError, ValueError, KeyError, TypeError):
                log.exception("Skipping unreadable book %s", path.name)
                continue
            books.append(shown(book))
        return sorted(books, key=lambda b: b.get("created", ""), reverse=True)


@router.post("")
def add_book(book: NewBook) -> dict:
    with notes.lock:
        return shown(write_details(new_book(book.title, book.author)))


@router.patch("/{book_id}")
def change_book(book_id: BookId, details: BookDetails) -> dict:
    with notes.lock:
        return shown(write_details(read_details(book_id) | details.model_dump(exclude_none=True)))


@router.delete("/{book_id}", status_code=204)
def remove_book(book_id: BookId) -> None:
    """Remove a book. Its notes are kept, without a book."""
    with notes.lock:
        read_details(book_id)
        for note in notes.all_notes():
            if note.get("book") == book_id:
                notes.write_json(notes.note_path(note["id"]), note | {"book": None})
        for path in (home() / f"{book_id}.json", text_path(book_id), cover_path(book_id), home() / f"{book_id}.digest.json"):
            path.unlink(missing_ok=True)


@router.get("/{book_id}/cover")
def get_cover(book_id: BookId) -> Response:
    try:
        image = cover_path(book_id).read_bytes()
    except FileNotFoundError:
        raise HTTPException(404, "This book has no cover.")
    return Response(image, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=31536000"})


@router.get("/{book_id}/passage")
def get_passage(book_id: BookId, section: Annotated[int, Query(ge=0)], start: Annotated[int, Query(ge=0)]) -> dict:
    """The text around a reference."""
    with notes.lock:
        book = read_details(book_id)
        try:
            sections = json.loads(text_path(book_id).read_text(encoding="utf-8"))["sections"]
            text, label = sections[section]["text"], sections[section]["label"]
        except (FileNotFoundError, IndexError):
            raise HTTPException(404, "This passage is no longer in the book.")
    begin = max(0, start - AROUND)
    begin = begin and text.find(" ", begin) + 1
    end = min(len(text), start + AROUND)
    end = end if end == len(text) else text.rfind(" ", begin, end)
    return {
        "title": book["title"],
        "label": label or f"{round(100 * start / max(len(text), 1))}% in",
        "text": text[begin:end],
        "cut_before": begin > 0,
        "cut_after": end < len(text),
    }
