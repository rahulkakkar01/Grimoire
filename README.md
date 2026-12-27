# Grimoire

A notebook that checks what you write. The AI finds wrong facts, fixes spelling, and helps shape rough notes.

- **Check** the text you select, or switch on **Auto-correct** to have each sentence checked once, when you finish it. It is only checked again if you edit it or ask for a recheck.
  Spelling and grammar are fixed at once (Ctrl+Z undoes it). Wrong words are crossed out in red, with the correction in
  the margin: choose **Correct it** or **Keep mine**. A dotted yellow line means it can't be confirmed. Correct text turns
  green for a moment, then the colour fades. In a narrow window, open the marked text to see the explanation.
- **Summarise, Rewrite, Expand** and **Prettify** work on the selection or the whole note, always with a preview.
- **New note** opens a blank page straight away. When you pause, the AI fills the empty heading from your text (the
  first 6,000 characters are sent, once). Change it in the note, or type your own first.
- **Books:** upload a PDF, EPUB or text file, then pick the book at the top of a note. Facts are checked against the
  book first, with a quote you can open, then against general knowledge. With only a title, the AI uses what it knows
  about the book. PDFs that are scanned pictures are refused, because they have no text to search.
- The **Overview** page has your latest note, earlier notes, a shelf of your books, tasks and a scratch pad.
- Organise notes with notebooks, tags, pins and search. Deleted notes stay in Trash for 30 days.
- Settings cover the background (five colours, with pixel art, an illustration or neither), font, text size, page width, line spacing, formatting buttons, rewrite tone,
  summary length and the auto-correct delay.
- Export to Markdown, PDF (through the print window) or the clipboard.

Press **Ctrl+F** to find any note, book, task or command.

## Start

1. Copy `.env.example` to `.env` and add a Google Gemini or Anthropic API key. Gemini is used if both are set.
2. Run `start.cmd` and open http://127.0.0.1:8000.

Needs Python 3.10+ and Node 20.19+. The model is set by `GEMINI_MODEL` or `CLAUDE_MODEL` in `.env`.

With Claude, checks search the web and cite sources. With Gemini, the AI judges from its own knowledge, so there are no
sources and recent facts may be judged wrongly.

Notes, tasks and books are kept in the `notes` folder (set `GRIMOIRE_NOTES` to use another); copy that folder to back them up. Settings
are kept in the browser. For a book, its text and cover are kept but not the original file. When you
upload it, the AI reads the whole text once, in parts, and saves a summary and the main points; the book can be used when
that is done. Each check then sends those, plus the few passages that match. Text you check or change with AI is sent to Google or Anthropic, along with the surrounding
paragraph for checks (or, with auto-correct, up to 1,000 characters before it). Auto-correct puts sentences
finished close together in one AI request.

## Develop

```
.venv\Scripts\python -m uvicorn app:app --app-dir server --port 8000 --reload
cd web && npm run dev
```

After changing the interface, run `npm run build` in `web` so `start.cmd` serves the new version.

Server tests (no API calls): `.venv\Scripts\python -m pip install pytest httpx2`, then `python -m pytest` in `server`
using the same environment.
Interface tests: `npm test` in `web` (Node 22.18+).

There are no accounts or rate limits, so add those before hosting it anywhere public.
