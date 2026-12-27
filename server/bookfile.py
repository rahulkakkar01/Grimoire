"""Reads an uploaded book: its text in sections, plus title, author and cover."""

import io
import posixpath
import re
import threading
import zipfile
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import unquote
from xml.etree import ElementTree

import pypdfium2 as pdfium
from fastapi import HTTPException
from PIL import Image

MAX_UNPACKED = 300_000_000
COVER_WIDTH = 480
MIN_LETTERS = 200  # less than this isn't a book we can check against
MIN_LETTERS_PER_PAGE = 20

pdf_lock = threading.Lock()  # PDFium can only do one thing at a time


@dataclass
class Section:
    label: str
    text: str


@dataclass
class BookFile:
    kind: str
    sections: list[Section]
    title: str | None = None
    author: str | None = None
    cover: bytes | None = field(default=None, repr=False)


def refuse(message: str) -> HTTPException:
    return HTTPException(422, message)


def read_book(data: bytes, filename: str) -> BookFile:
    """Goes by the content first, because file names can be wrong."""
    try:
        if data[:1024].lstrip().startswith(b"%PDF"):
            book = read_pdf(data)
        elif data.startswith(b"PK"):
            book = read_epub(data)
        elif filename.lower().endswith((".txt", ".md")):
            book = read_text(data)
        else:
            raise refuse("This file type isn't supported. Use a PDF, EPUB or text file.")
    except HTTPException:
        raise
    except Exception as error:  # damaged files fail in many different ways
        raise refuse("This file couldn't be read. It may be damaged.") from error
    book.sections = [s for s in book.sections if s.text]
    if letters(book.sections) < MIN_LETTERS:
        raise refuse("There is almost no text in this file, so notes can't be checked against it.")
    return book


def letters(sections: list[Section]) -> int:
    return sum(sum(c.isalnum() for c in s.text) for s in sections)


def tidy(text: str) -> str:
    text = re.sub(r"[\ufffe\u00ad]\s*|(?<=\w)-\r?\n(?=[a-z])", "", text)  # words split over two lines
    return re.sub(r"\s+", " ", text.replace("\x00", "")).strip()


def shrink_cover(source: "bytes | Image.Image") -> bytes | None:
    """Redrawn as a small JPEG, so nothing from the original file is ever served."""
    try:
        image = Image.open(io.BytesIO(source)) if isinstance(source, bytes) else source
        image = image.convert("RGB")
        image.thumbnail((COVER_WIDTH, COVER_WIDTH * 2))
        out = io.BytesIO()
        image.save(out, "JPEG", quality=85)
        return out.getvalue()
    except Exception:  # a missing cover is no reason to refuse the book
        return None


# --- PDF ---


def read_pdf(data: bytes) -> BookFile:
    with pdf_lock:
        try:
            pdf = pdfium.PdfDocument(data)
        except pdfium.PdfiumError as error:
            if "password" in str(error).lower():
                raise refuse("This PDF is locked with a password. Save an unlocked copy and upload that.")
            raise
        try:
            sections = []
            for i in range(len(pdf)):
                page = pdf[i]
                words = page.get_textpage()
                sections.append(Section(f"Page {pdf.get_page_label(i) or i + 1}", tidy(words.get_text_range())))
                words.close()
                page.close()
            if letters(sections) < max(MIN_LETTERS, MIN_LETTERS_PER_PAGE * len(sections)):
                raise refuse(
                    "This PDF looks like scanned pictures of pages, so its text can't be read. "
                    "Use a version with selectable text, or add the book by title only."
                )
            meta = pdf.get_metadata_dict()
            first = pdf[0]
            scale = COVER_WIDTH / max(first.get_width(), 1)
            cover = shrink_cover(first.render(scale=min(scale, 4)).to_pil())
        finally:
            pdf.close()
    return BookFile("pdf", sections, tidy(meta.get("Title") or ""), tidy(meta.get("Author") or ""), cover)


# --- EPUB ---


class Words(HTMLParser):
    """The readable text of a chapter, and its first heading."""

    BREAKS = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "tr", "blockquote", "section"}

    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []
        self.heading: list[str] = []
        self.hidden = 0
        self.in_heading = False
        self.have_heading = False

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "title"):
            self.hidden += 1
        if tag in ("h1", "h2", "h3") and not self.have_heading:
            self.in_heading = True
        if tag in self.BREAKS:
            self.handle_data(" ")

    def handle_startendtag(self, tag, attrs):
        if tag in self.BREAKS:  # <title/> and the like must not hide the rest
            self.handle_data(" ")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "title"):
            self.hidden = max(0, self.hidden - 1)
        if tag in ("h1", "h2", "h3") and self.in_heading:
            self.in_heading = False
            self.have_heading = bool("".join(self.heading).strip())
        if tag in self.BREAKS:
            self.handle_data(" ")

    def handle_data(self, data):
        if self.hidden:
            return
        self.parts.append(data)
        if self.in_heading:
            self.heading.append(data)


def read_epub(data: bytes) -> BookFile:
    with zipfile.ZipFile(io.BytesIO(data)) as book:
        if sum(f.file_size for f in book.infolist()) > MAX_UNPACKED:
            raise refuse("This book is too large.")
        names = set(book.namelist())
        if "META-INF/container.xml" not in names:
            raise refuse("This file type isn't supported. Use a PDF, EPUB or text file.")
        container = ElementTree.fromstring(book.read("META-INF/container.xml"))
        package_path = container.find(".//{*}rootfile").attrib["full-path"]
        package = ElementTree.fromstring(book.read(package_path))
        folder = posixpath.dirname(package_path)

        def place(href: str) -> str:
            return posixpath.normpath(posixpath.join(folder, unquote(href)))

        items = {i.attrib["id"]: i for i in package.findall(".//{*}manifest/{*}item")}
        chapters = [
            place(items[ref.attrib["idref"]].attrib["href"])
            for ref in package.findall(".//{*}spine/{*}itemref")
            if ref.attrib.get("idref") in items
        ]
        if "META-INF/encryption.xml" in names:
            locks = ElementTree.fromstring(book.read("META-INF/encryption.xml"))
            locked = {unquote(r.attrib.get("URI", "")) for r in locks.iter() if r.tag.endswith("CipherReference")}
            if locked & set(chapters):
                raise refuse("This book is copy-protected, so its text can't be read. You can add it by title only.")

        sections = []
        for path in chapters:
            if path not in names:
                continue
            words = Words()
            words.feed(book.read(path).decode("utf-8", "replace"))
            words.close()
            heading = tidy("".join(words.heading))[:80]
            sections.append(Section(heading or f"Part {len(sections) + 1}", tidy("".join(words.parts))))

        return BookFile("epub", sections, first_text(package, "title"), first_text(package, "creator"), epub_cover(book, package, items, place))


def first_text(package: ElementTree.Element, name: str) -> str | None:
    found = package.find(f".//{{*}}metadata/{{*}}{name}")
    return tidy(found.text or "") if found is not None else None


def epub_cover(book: zipfile.ZipFile, package: ElementTree.Element, items: dict, place) -> bytes | None:
    item = next((i for i in items.values() if "cover-image" in i.attrib.get("properties", "").split()), None)
    if item is None:  # the older way of marking it
        named = next((m for m in package.findall(".//{*}metadata/{*}meta") if m.attrib.get("name") == "cover"), None)
        item = items.get(named.attrib.get("content", "")) if named is not None else None
    if item is None or not item.attrib.get("media-type", "").startswith("image/"):
        return None
    try:
        return shrink_cover(book.read(place(item.attrib["href"])))
    except KeyError:
        return None


# --- Plain text ---

CHAPTER = re.compile(r"^[ \t]*(?:#{1,3}[ \t]+(\S.*)|((?:chapter|part|book)[ \t]+[\w.]+\b.{0,60}))$", re.I | re.M)


def read_text(data: bytes) -> BookFile:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "cp1252", "replace")
    marks = list(CHAPTER.finditer(text))
    if not marks:
        return BookFile("text", [Section("", tidy(text))])  # places in it are given as a percentage
    sections = [Section("Opening", tidy(text[: marks[0].start()]))]
    for mark, following in zip(marks, [*marks[1:], None]):
        end = following.start() if following else len(text)
        sections.append(Section(tidy(mark.group(1) or mark.group(2))[:80], tidy(text[mark.start() : end])))
    return BookFile("text", sections)
