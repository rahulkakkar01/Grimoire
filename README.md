<div align="center">

<img src="web/public/logo.svg" width="128" height="128" alt="A pixel cat sitting on a red book">

# Grimoire

**A notebook that checks what you write.**

The AI finds wrong facts, fixes spelling and helps shape rough notes.<br>
Give it the book you're reading, and it checks your notes against the text.

[What it does](#what-it-does) &nbsp;&nbsp; [Get started](#get-started) &nbsp;&nbsp; [Backgrounds](#backgrounds) &nbsp;&nbsp; [Your notes and the AI](#your-notes-and-the-ai) &nbsp;&nbsp; [Develop](#develop)

<img src="docs/overview.webp" alt="The Overview page: the latest note with a wrong phrase crossed out, earlier notes, and a shelf of books with Frankenstein open">

</div>

## What it does

### Corrections sit beside your sentence

<img src="docs/note.webp" alt="A note about Frankenstein. The words 'his wife' are crossed out, and the margin says 'his sister' with the reason and two buttons, Correct it and Keep mine">

Select some text and choose **Check**, or switch on **Auto-correct** to have each sentence checked once, when you finish it.

| In your note | What it means |
| :-- | :-- |
| ~~Crossed out in red~~ | It's wrong. The correction is in the margin: choose **Correct it** or **Keep mine**. |
| Dotted yellow line | It can't be confirmed. |
| Green | It's correct. The colour fades after a moment. |

Auto-correct also fixes spelling and grammar at once, and Ctrl+Z undoes it. A sentence is only checked again if you edit it or ask for a recheck. In a narrow window, open the marked text to see the explanation.

### Your books are the first source

Upload a PDF, EPUB or text file, then pick the book at the top of a note. Facts are checked against the book first, with a quote you can open, then against general knowledge.

With only a title, the AI uses what it knows about the book. PDFs that are scanned pictures are refused, because they have no text to search.

### And the rest

- **New note** opens a blank page straight away. When you pause, the AI writes the heading from your text. Change it in the note, or type your own first.
- **Summarise, Rewrite, Expand and Prettify** work on the selection or the whole note, always with a preview.
- **Overview** has your latest note, earlier notes, a shelf of your books, tasks and a scratch pad.
- **Notebooks, tags, pins and search** keep notes in order. Deleted notes stay in Trash for 30 days.
- **Export** to Markdown, PDF (through the print window) or the clipboard.

## Get started

You need Windows, Python 3.10+, Node 20.19+ and an API key from [Google Gemini](https://aistudio.google.com) or [Anthropic](https://platform.claude.com).

1. Copy `.env.example` to `.env` and add your key.
2. Run `start.cmd`. The first run installs what it needs.
3. Open http://127.0.0.1:8000.

| | With Claude | With Gemini |
| :-- | :-- | :-- |
| **Checks rely on** | A web search, with sources | The AI's own knowledge, so recent facts may be judged wrongly |
| **Choose a model** | `CLAUDE_MODEL` in `.env` | `GEMINI_MODEL` in `.env` |

Gemini is used if both keys are set.

### Shortcuts

| Keys | What they do |
| :-- | :-- |
| <kbd>Ctrl</kbd> <kbd>F</kbd> | Find any note, book, task or command |
| <kbd>Alt</kbd> <kbd>N</kbd> | New note |
| <kbd>Ctrl</kbd> <kbd>Enter</kbd> | Check the selected text |
| <kbd>Ctrl</kbd> <kbd>.</kbd> | Go to the next thing to review |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>F</kbd> | Focus mode |
| <kbd>Ctrl</kbd> <kbd>,</kbd> | Settings |

## Backgrounds

Five colours, with pixel art, an illustration or neither. Pick them in Settings, along with the font, text size, page width, line spacing, formatting buttons, rewrite tone, summary length and auto-correct delay.

<table>
  <tr>
    <td width="50%"><img src="docs/theme-plum.webp" alt="The Notes page over a pond at dusk"><br>Dark plum, Pond at dusk</td>
    <td width="50%"><img src="docs/theme-espresso.webp" alt="The Books page over a pixel art reading nook with a lamp and a shelf of books"><br>Warm espresso, Reading nook</td>
  </tr>
  <tr>
    <td><img src="docs/theme-teal.webp" alt="A book page over a pixel art ship in the ice"><br>Deep teal, Ship in the ice</td>
    <td><img src="docs/theme-soft.webp" alt="The Overview page over pale mountains"><br>Soft white, Arctic night</td>
  </tr>
</table>

## Your notes and the AI

**On your computer.** Notes, tasks and books are kept in the `notes` folder. Copy that folder to back them up, or set `GRIMOIRE_NOTES` to use another. Settings are kept in the browser. For a book, its text and cover are kept but not the original file.

**Sent to Google or Anthropic:**

| When you | What is sent |
| :-- | :-- |
| Check a selection | The text and the paragraph around it |
| Use Auto-correct | The finished sentences and up to 1,000 characters before them. Sentences finished close together share one request. |
| Check a note about a book | Also the book's summary and main points, and the few passages that match |
| Summarise, rewrite, expand or prettify | The text you chose |
| Pause in a new note with no heading | Up to its first 6,000 characters, normally once |
| Upload a book | Its whole text once, in parts, to save a summary and the main points. The book can be used when that's done. |

## Develop

Run these in two terminals, both from the project folder:

```
.venv\Scripts\python -m uvicorn app:app --app-dir server --port 8000 --reload
```

```
cd web
npm run dev
```

After changing the interface, run `npm run build` in `web` so `start.cmd` serves the new version.

| Tests | How to run them |
| :-- | :-- |
| Server (no API calls) | `.venv\Scripts\python -m pip install pytest httpx2`, then `python -m pytest` in `server` with the same environment |
| Interface | `npm test` in `web` (Node 22.18+) |

There are no accounts or rate limits, so add those before hosting it anywhere public.
