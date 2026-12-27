"""Note storage tests, in a temporary folder."""

import json
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

import app as server

client = TestClient(server.app)
DOC = {"type": "doc", "content": []}


@pytest.fixture(autouse=True)
def folder(monkeypatch, tmp_path):
    monkeypatch.setenv("GRIMOIRE_NOTES", str(tmp_path))
    return tmp_path


def create(text="Hello"):
    note_id = str(uuid4())
    assert client.put(f"/api/notes/{note_id}", json={"doc": DOC, "text": text, "rev": 0}).status_code == 200
    return f"/api/notes/{note_id}"


def listed():
    return client.get("/api/notes").json()


def test_first_run_then_saved_note():
    assert listed() == {"fresh": True, "folders": [], "notes": []}
    url = create()
    assert listed()["fresh"] is False
    assert listed()["notes"][0]["text"] == "Hello" and "doc" not in listed()["notes"][0]
    assert client.get(url).json()["doc"] == DOC


def test_older_version_cannot_overwrite():
    url = create()
    assert client.put(url, json={"doc": DOC, "text": "New", "rev": 1}).json()["rev"] == 2
    assert client.put(url, json={"doc": DOC, "text": "Stale", "rev": 1}).status_code == 409
    assert client.get(url).json()["text"] == "New"


def test_details_change_only_what_was_sent():
    url = create()
    client.post("/api/folders", json={"name": "Work"})
    client.patch(url, json={"folder": "Work", "tags": ["#a", "a", " "], "name": "Plan"})
    note = client.patch(url, json={"pinned": True}).json()
    assert (note["folder"], note["tags"], note["name"], note["pinned"], note["rev"]) == ("Work", ["a"], "Plan", True, 1)
    assert client.patch(url, json={"folder": "Missing"}).status_code == 404


def test_folders_rename_and_remove_keep_notes():
    url = create()
    client.post("/api/folders", json={"name": "Work"})
    client.patch(url, json={"folder": "Work"})
    renamed = client.post("/api/folders", json={"name": "Work", "rename_to": "Job"}).json()
    assert renamed["folders"] == ["Job"] and renamed["notes"][0]["folder"] == "Job"
    removed = client.post("/api/folders/remove", json={"name": "Job"}).json()
    assert removed["folders"] == [] and removed["notes"][0]["folder"] is None


def test_trash_restores_and_empties_itself(folder):
    url = create()
    assert client.delete(url).status_code == 409
    assert client.patch(url, json={"trashed": True}).json()["deleted"]
    assert client.patch(url, json={"trashed": False}).json()["deleted"] is None
    client.patch(url, json={"trashed": True})
    assert len(listed()["notes"]) == 1
    file = next(folder.glob("*-*.json"))
    file.write_text(json.dumps(json.loads(file.read_text()) | {"deleted": "2020-01-01T00:00:00+00:00"}))
    assert listed()["notes"] == [] and not file.exists()


def test_unreadable_note_is_skipped_but_kept(folder):
    create()
    broken = folder / f"{uuid4()}.json"
    broken.write_text("{oops")
    assert len(listed()["notes"]) == 1 and broken.exists()


def test_only_note_ids_and_local_hosts_are_accepted():
    assert client.get("/api/notes/library").status_code == 422
    assert client.get("/api/notes", headers={"host": "evil.example"}).status_code == 400


def test_checked_sentences_are_kept_and_reviews_counted():
    def text(check_id, verdict):
        mark = {"type": "factCheck", "attrs": {"check": {"id": check_id, "verdict": verdict}}}
        return {"type": "text", "text": "x", "marks": [mark]}

    parts = [text("a", "wrong"), text("a", "wrong"), text("b", "unsure"), text("c", "correct")]
    doc = {"type": "doc", "content": [{"type": "paragraph", "content": parts}]}
    url = f"/api/notes/{uuid4()}"
    saved = client.put(url, json={"doc": doc, "text": "x", "rev": 0, "checked": ["k1"]}).json()
    assert saved["review"] == 2 and "checked" not in saved
    client.put(url, json={"doc": doc, "text": "y", "rev": 1})
    assert client.get(url).json()["checked"] == ["k1"]
