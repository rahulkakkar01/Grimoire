"""Book tests: reading files, finding passages, and references that can be trusted. No AI requests."""

import asyncio
import io
import json
import zipfile
from uuid import uuid4

import httpx
import pypdfium2 as pdfium
import pytest
from fastapi.testclient import TestClient
from PIL import Image

import app as server
import books
import gemini
import notes
import reader

client = TestClient(server.app)
FILLER = "The garden was quiet and the days went by slowly while everyone waited for news from the coast. "
STORY = (
    "Chapter 1\n" + FILLER * 30 + "\nChapter 2\n" + FILLER * 20
    + "Mr. Kellgrove founded the lighthouse in 1872, after the great storm. " + FILLER * 20
)


@pytest.fixture(autouse=True)
def folder(monkeypatch, tmp_path):
    monkeypatch.setenv("GRIMOIRE_NOTES", str(tmp_path))
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(reader, "GAP", 0)
    # Most tests aren't about reading, so books are ready at once.
    monkeypatch.setattr(reader, "start", lambda book_id: client.post(f"/api/books/{book_id}/use"))
    return tmp_path


def upload(data, filename="story.txt", **params):
    data = data.encode() if isinstance(data, str) else data
    headers = {"Content-Type": "application/octet-stream"}
    return client.post("/api/books/file", params={"filename": filename} | params, content=data, headers=headers)


def pdf(*pages):
    """A tiny PDF with one line of text per page."""
    parts, offsets, out = [], [], b"%PDF-1.4\n"
    kids = " ".join(f"{4 + 2 * i} 0 R" for i in range(len(pages)))
    parts += ["<</Type/Catalog/Pages 2 0 R>>", f"<</Type/Pages/Kids[{kids}]/Count {len(pages)}>>"]
    parts += ["<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    for i, text in enumerate(pages):
        stream = f"BT /F1 4 Tf 10 700 Td ({text}) Tj ET"
        page = f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents {5 + 2 * i} 0 R/Resources<</Font<</F1 3 0 R>>>>>>"
        parts += [page, f"<</Length {len(stream)}>>stream\n{stream}\nendstream"]
    for i, part in enumerate(parts, 1):
        offsets.append(len(out))
        out += f"{i} 0 obj{part}endobj\n".encode()
    table = "".join(f"{o:010} 00000 n \n" for o in offsets)
    size = len(parts) + 1
    end = f"xref\n0 {size}\n0000000000 65535 f \n{table}trailer<</Size {size}/Root 1 0 R>>\nstartxref\n{len(out)}\n%%EOF"
    return out + end.encode()


def epub(encrypted=False, cover=True):
    picture = io.BytesIO()
    Image.new("RGB", (900, 1400), "navy").save(picture, "PNG")
    package = """<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:title>The Light</dc:title><dc:creator>A. Writer</dc:creator><meta name="cover" content="pic"/></metadata>
      <manifest><item id="c1" href="text/one%20a.xhtml"/><item id="pic" href="pic.png" media-type="image/png"/></manifest>
      <spine><itemref idref="c1"/></spine></package>"""
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="O/p.opf"/></rootfiles></container>')
        z.writestr("O/p.opf", package)
        z.writestr("O/text/one a.xhtml", f"<html><head><title/></head><body><h1>The <i>Storm</i></h1><p>{FILLER * 5}</p></body></html>")
        if cover:
            z.writestr("O/pic.png", picture.getvalue())
        if encrypted:
            z.writestr("META-INF/encryption.xml", '<e><CipherReference URI="O/text/one%20a.xhtml"/></e>')
    return out.getvalue()


# --- Reading files ---


def test_text_book_gets_a_name_from_its_file_and_no_cover():
    book = upload(STORY, "the_old_lighthouse.txt").json()
    assert (book["title"], book["kind"], book["cover"]) == ("the old lighthouse", "text", None)
    assert client.get(f"/api/books/{book['id']}/cover").status_code == 404


def test_pdf_uses_its_first_page_as_cover():
    book = upload(pdf(FILLER * 2, FILLER * 2), "a.pdf", title="My PDF").json()
    assert book["title"] == "My PDF" and book["kind"] == "pdf"
    picture = client.get(f"/api/books/{book['id']}/cover")
    assert picture.headers["content-type"] == "image/jpeg"
    assert Image.open(io.BytesIO(picture.content)).size[0] <= 480
    assert books.find_passages(book["id"], ["The garden was quiet"], "")[0].label == "Page 1"


def test_epub_details_chapters_and_cover():
    book = upload(epub(), "x.epub").json()
    assert (book["title"], book["author"], book["kind"]) == ("The Light", "A. Writer", "epub")
    assert book["cover"]
    assert books.find_passages(book["id"], ["quiet garden"], "")[0].label == "The Storm"


@pytest.mark.parametrize(
    ("data", "name", "reason"),
    [
        (pdf("", "", ""), "scan.pdf", "scanned"),
        (b"%PDF-1.4 broken", "bad.pdf", "damaged"),
        (epub(encrypted=True), "drm.epub", "copy-protected"),
        (b"PK\x03\x04broken", "bad.epub", "damaged"),
        (b"\x00\x01", "program.exe", "isn't supported"),
        (b"Too short.", "short.txt", "almost no text"),
    ],
)
def test_unusable_files_are_refused_and_leave_nothing_behind(data, name, reason):
    response = upload(data, name)
    assert response.status_code == 422 and reason in response.json()["detail"]
    assert client.get("/api/books").json() == []


def test_files_sent_by_other_websites_are_refused():
    response = client.post("/api/books/file?filename=a.txt", content=STORY, headers={"Content-Type": "text/plain"})
    assert response.status_code == 415


# --- Looking after books ---


def test_title_only_book_can_be_changed_and_get_a_file_later():
    book = client.post("/api/books", json={"title": " Dune ", "author": "F. Herbert"}).json()
    assert book["title"] == "Dune" and book["kind"] is None
    assert client.patch(f"/api/books/{book['id']}", json={"status": "finished"}).json()["status"] == "finished"
    assert upload(STORY, book=book["id"]).json() | {"kind": None} == book | {"status": "finished", "ready": False}
    assert len(client.get("/api/books").json()) == 1


def test_removing_a_book_keeps_its_notes(folder):
    book = upload(STORY).json()
    url = f"/api/notes/{uuid4()}"
    client.put(url, json={"doc": {}, "text": "x", "rev": 0})
    assert client.patch(url, json={"book": book["id"]}).json()["book"] == book["id"]
    assert client.patch(url, json={"book": str(uuid4())}).status_code == 404
    assert client.delete(f"/api/books/{book['id']}").status_code == 204
    assert client.get(url).json()["book"] is None
    assert list((folder / "books").iterdir()) == []


# --- Passages and quotes ---


def test_the_right_passage_is_found():
    book = upload(STORY).json()
    found = books.find_passages(book["id"], ["Kellgrove founds a lighthouse"], "")
    assert any("Kellgrove" in p.text and p.label == "Chapter 2" for p in found)
    assert sum(len(p.text) for p in found) < len(STORY) / 1.5


def test_pronouns_use_the_context():
    text = FILLER * 40 + "Kellgrove was born in Aberdeen. " + FILLER * 40 + "The cook was born in Leeds. " + FILLER * 40
    book = upload(text).json()
    found = books.find_passages(book["id"], ["He was born there."], "Kellgrove arrived by boat.")
    assert "Kellgrove" in " ".join(p.text for p in found)


def test_passages_cover_the_whole_text():
    text = "".join(f"Word{i} " for i in range(5000)).strip()
    end = 0
    for piece in books.cut(0, {"label": "", "text": text}):
        assert piece.start <= end and text[piece.start : piece.start + len(piece.text)] == piece.text
        end = piece.start + len(piece.text)
    assert end == len(text)
    assert books.cut(0, {"label": "", "text": "x" * 5000})  # no spaces at all


def test_quotes_must_really_be_there():
    passage = books.Passage(0, 100, "He said: “The storm\u2019s over,” and left.", "Page 1")
    assert books.find_quote(passage, 'the storm\'s over, "and left"') == (110, "The storm\u2019s over,” and left")
    assert books.find_quote(passage, "The storm is over") is None


# --- Checking against a book ---


@pytest.fixture
def google(monkeypatch):
    """Answers every request with the given verdict; keeps what was sent."""
    sent = []
    verdict = {"verdict": "correct", "explanation": "Yes.", "correction": None, "fixes": [], "source_urls": []}

    def answer_with(**overrides):
        def handle(request):
            body = json.loads(request.content)
            sent.append(body["contents"][0]["parts"][0]["text"] + body["systemInstruction"]["parts"][0]["text"])
            text = json.dumps({"results": [verdict | {"sentence": 1} | overrides]})
            return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": "STOP"}]})

        monkeypatch.setattr(gemini, "http_client", lambda timeout: httpx.AsyncClient(transport=httpx.MockTransport(handle)))
        return sent

    return answer_with


def check(book_id, text="Kellgrove founded the lighthouse in 1872."):
    response = client.post("/api/check-sentences", json={"sentences": [text], "book": book_id})
    assert response.status_code == 200, response.text
    return response.json()["results"][0]


def test_reference_has_a_real_quote_that_opens_the_passage(google):
    book = upload(STORY, title="The Light").json()
    found = books.find_passages(book["id"], ["Kellgrove founded the lighthouse in 1872."], "")
    number = next(i for i, p in enumerate(found, 1) if "Kellgrove" in p.text)
    sent = google(basis="book", passage=f"P{number}", quote="mr kellgrove founded the lighthouse in 1872")
    result = check(book["id"])
    assert result["basis"] == "book"
    place = result["reference"]
    assert (place["title"], place["label"]) == ("The Light", "Chapter 2")
    assert place["quote"] == "Mr. Kellgrove founded the lighthouse in 1872"
    assert "The Light" in sent[0] and len(sent[0]) < len(STORY)
    shown = client.get(f"/api/books/{book['id']}/passage", params={k: place[k] for k in ("section", "start")}).json()
    assert place["quote"] in shown["text"] and shown["cut_before"]


def test_invented_quotes_and_passages_are_dropped(google):
    book = upload(STORY).json()
    google(basis="book", passage="P1", quote="words that are not in the book")
    result = check(book["id"])
    assert result["basis"] == "book" and result["reference"]["quote"] is None
    google(basis="book", passage="P99", quote="Mr. Kellgrove founded the lighthouse")
    result = check(book["id"])
    assert result["basis"] == "general" and result["reference"] is None


def test_a_title_only_book_is_never_quoted(google):
    book = client.post("/api/books", json={"title": "Dune"}).json()
    sent = google(basis="book", passage="P1", quote="Fear is the mind-killer")
    result = check(book["id"])
    assert result["basis"] == "title" and result["reference"] is None
    assert "Dune" in sent[0]


def test_a_removed_book_falls_back_to_a_normal_check(google):
    google()
    assert check(str(uuid4()))["basis"] is None


# --- Tasks and scratch pad ---


def test_workspace_starts_with_samples_and_keeps_changes():
    first = client.get("/api/workspace").json()
    assert first["name"] is None and len(first["tasks"]) == 3
    client.patch("/api/workspace", json={"name": " Sam ", "scratch": "Buy ink"})
    note = str(uuid4())
    task = client.post("/api/workspace/tasks", json={"title": "Read", "note": note}).json()["tasks"][-1]
    assert (task["done"], task["note"]) == (False, note)
    client.patch(f"/api/workspace/tasks/{task['id']}", json={"done": True})
    client.delete(f"/api/workspace/tasks/{first['tasks'][0]['id']}")
    last = client.get("/api/workspace").json()
    assert (last["name"], last["scratch"]) == ("Sam", "Buy ink")
    assert [t["done"] for t in last["tasks"]] == [False, False, True]
    assert client.delete(f"/api/workspace/tasks/{uuid4()}").status_code == 404
    assert client.post("/api/workspace/tasks", json={"title": "  "}).status_code == 422

# --- Reading the whole book ---

LONG = "".join(f"\nChapter {i}\n" + FILLER * 60 + f"The keeper number {i} was called Name{i}. " for i in range(1, 41))


@pytest.fixture
def ai(monkeypatch):
    """Stands in for the AI that reads. Queue errors or replies in `next`; otherwise every part gets a note."""
    state = {"calls": [], "next": [], "sleeps": []}

    async def ask(system, text, max_tokens, schema):
        state["calls"].append(text)
        if state["next"]:
            reply = state["next"].pop(0)
            if isinstance(reply, Exception):
                raise reply
            return reply
        number = int(text.split('number="')[1].split('"')[0])
        points = [{"section": number, "text": f"A lamplighter took over in part {len(state['calls'])}."}, {"section": 999, "text": "x"}]
        return json.dumps({"summary": f"Summary {len(state['calls'])}.", "points": points})

    async def sleep(seconds):
        state["sleeps"].append(seconds)

    monkeypatch.setattr(reader, "ask", ask)
    monkeypatch.setattr(reader.asyncio, "sleep", sleep)
    monkeypatch.setattr(reader, "start", lambda book_id: None)
    monkeypatch.setattr(reader, "one_at_a_time", asyncio.Lock())
    return state


def shelf():
    return client.get("/api/books").json()[0]


def test_parts_cover_the_whole_book():
    sections = [{"text": "a" * 70_000}, {"text": "b" * 70_000}, {"text": ""}, {"text": "c" * 250_000}, {"text": "d"}]
    parts = reader.cut_parts(sections)
    assert all(sum(len(t) for _, t in p) <= reader.PART for p in parts)
    for number, section in enumerate(sections):
        assert "".join(t for p in parts for n, t in p if n == number) == section["text"]


def test_a_book_waits_until_it_is_read(ai):
    book = upload(LONG).json()
    assert book["ready"] is False
    refused = client.post("/api/check", json={"text": "Name3 was a keeper.", "book": book["id"]})
    assert refused.status_code == 409 and "still reading" in refused.json()["detail"]
    asyncio.run(reader.read(book["id"]))
    assert len(ai["calls"]) == 3 and shelf()["ready"] and shelf()["progress"] is None
    summary, points = reader.recall(book["id"], ["Who was the lamplighter?"], "")
    assert summary == "Summary 1.\nSummary 2.\nSummary 3."
    assert points and all(p["section"] != 999 for p in points)


def test_the_book_page_shows_what_was_learned(ai):
    book = upload(LONG).json()
    assert client.get(f"/api/books/{book['id']}/about").json() == {"summary": [], "points": []}
    asyncio.run(reader.read(book["id"]))
    about = client.get(f"/api/books/{book['id']}/about").json()
    assert about["summary"] == ["Summary 1.", "Summary 2.", "Summary 3."]
    assert about["points"] == [f"A lamplighter took over in part {i}." for i in (1, 2, 3)]
    client.delete(f"/api/books/{book['id']}")
    assert client.get(f"/api/books/{book['id']}/about").status_code == 404


def test_reading_goes_on_after_a_limit_and_after_a_restart(ai):
    book = upload(LONG).json()
    ai["next"] += [json.dumps({"summary": "One.", "points": []})]
    ai["next"] += [server.HTTPException(429, "Limit reached.")] * reader.BUSY_TRIES
    asyncio.run(reader.read(book["id"]))
    assert shelf()["problem"] == "Limit reached." and shelf()["progress"] == [1, 3] and not shelf()["ready"]
    assert ai["sleeps"][1:4] == [60, 120, 240]
    asyncio.run(reader.read(book["id"]))
    assert shelf()["ready"] and shelf()["problem"] is None
    assert len(ai["calls"]) == 1 + reader.BUSY_TRIES + 2  # the first part wasn't read twice


def test_a_part_the_ai_declines_is_skipped_and_counted(ai):
    book = upload(LONG).json()
    ai["next"] += [server.HTTPException(422, "Declined.")] * reader.BAD_TRIES
    asyncio.run(reader.read(book["id"]))
    assert shelf()["ready"] and shelf()["skipped"] == 1


def test_a_new_file_or_a_removed_book_stops_old_reading(ai):
    book = upload(LONG).json()
    asyncio.run(reader.read(book["id"]))
    assert upload(STORY, book=book["id"]).json()["ready"] is False
    asyncio.run(reader.read(book["id"]))
    assert reader.recall(book["id"], ["x"], "")[0] == "Summary 4."
    client.delete(f"/api/books/{book['id']}")
    asyncio.run(reader.read(book["id"]))
    assert list((notes.home() / "books").iterdir()) == []


def test_books_from_before_reading_are_picked_up(ai, monkeypatch):
    book = upload(STORY).json()
    path = notes.home() / "books" / f"{book['id']}.json"
    old = {k: v for k, v in json.loads(path.read_text()).items() if k not in ("file", "ready", "progress", "problem", "skipped")}
    path.write_text(json.dumps(old))
    started = []
    monkeypatch.setattr(reader, "start", started.append)
    client.post("/api/books", json={"title": "Dune"})
    reader.resume_all()
    assert started == [book["id"]]
    asyncio.run(reader.read(book["id"]))
    assert [b["ready"] for b in client.get("/api/books").json()] == [True, True]


def test_what_was_learned_reaches_the_check_and_finds_other_pages(ai, google):
    book = upload(LONG).json()
    note = {"section": 36, "text": "The lamplighter retired early."}
    ai["next"] += [json.dumps({"summary": "All about keepers.", "points": []})] * 2
    ai["next"] += [json.dumps({"summary": "The end.", "points": [note]})]
    asyncio.run(reader.read(book["id"]))
    sent = google(basis="summary")
    assert check(book["id"], "The lamplighter retired early.")["basis"] == "summary"
    assert "All about keepers." in sent[0] and "- The lamplighter retired early." in sent[0]
    assert 'place="Chapter 37"' in sent[0]


def test_slow_answers_are_tried_once_more(monkeypatch):
    tries = []

    async def send(*args):
        tries.append(args[-1])
        if len(tries) == 1:
            raise server.HTTPException(504, "Gemini took too long to answer. Try again.")
        return "Done."

    monkeypatch.setattr(gemini, "send", send)
    assert asyncio.run(gemini.generate("s", "t", 10, timeout=25, tries=2)) == "Done."
    assert tries == [25, 25]
