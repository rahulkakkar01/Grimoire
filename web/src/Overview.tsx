import type { JSONContent } from '@tiptap/core'
import { useEffect, useRef, useState } from 'react'
import type { Book } from './books'
import type { Check } from './checks'
import { byRecent, fetchNote, textOf, titleOf, type Note, type NoteMeta } from './library'
import { timeAgo } from './pages'
import { Shelf } from './Shelf'
import { TaskList, type TaskActions } from './Tasks'
import { Icon } from './ui'
import type { Task } from './workspace'

interface Props {
  name: string
  notes: NoteMeta[]
  books: Book[]
  tasks: Task[]
  scratch: string
  taskActions: TaskActions
  onOpenNote: (id: string) => void
  onOpenBook: (id: string) => void
  onNew: (what: 'note' | 'book' | 'task') => void
  onScratch: (text: string, keepalive?: boolean) => Promise<void>
}

export function Overview(props: Props) {
  const { notes, books, onNew, onOpenNote } = props
  return (
    <div className="content overview">
      <Header name={props.name} onNew={onNew} />
      <NotesSection notes={notes} onOpen={onOpenNote} />
      <BooksSection books={books} notes={notes} onOpen={props.onOpenBook} onNew={() => onNew('book')} />
      <div className="pair">
        <section className="panel tasks-panel" aria-label="Tasks">
          <h2>Tasks</h2>
          <TaskList tasks={props.tasks} actions={props.taskActions} />
        </section>
        <ScratchPad text={props.scratch} onSave={props.onScratch} />
      </div>
    </div>
  )
}

const greeting = (hour: number) => (hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')

function Header({ name, onNew }: Pick<Props, 'name' | 'onNew'>) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return (
    <header className="greeting">
      <div>
        <h1>
          {greeting(now.getHours())}
          {name && `, ${name}`}
        </h1>
        <p>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      </div>
      <div className="pills">
        <button type="button" className="pill pill-main" onClick={() => onNew('note')}>
          New note
        </button>
        <button type="button" className="pill" onClick={() => onNew('book')}>
          New book
        </button>
        <button type="button" className="pill" onClick={() => onNew('task')}>
          New task
        </button>
      </div>
    </header>
  )
}

const facts = (n: number) => `Review ${n} ${n === 1 ? 'fact' : 'facts'}`

function NotesSection({ notes, onOpen }: { notes: NoteMeta[]; onOpen: (id: string) => void }) {
  const [latest, ...earlier] = [...notes].sort(byRecent)
  if (!latest) {
    return (
      <section className="panel" aria-label="Notes" data-tour="notes">
        <p className="empty">Your notes will appear here.</p>
      </section>
    )
  }
  return (
    <section className="panel notes-panel" aria-label="Notes" data-tour="notes">
      <article>
        <h2>
          <button type="button" onClick={() => onOpen(latest.id)}>
            {titleOf(latest)}
          </button>
        </h2>
        <Opening meta={latest} />
        <button type="button" className={latest.review ? 'text-link' : 'text-link text-link-plain'} onClick={() => onOpen(latest.id)}>
          {latest.review ? facts(latest.review) : 'Keep writing'}
        </button>
      </article>
      {earlier.length > 0 && (
        <div className="earlier">
          <h2>Earlier notes</h2>
          <ul>
            {earlier.slice(0, 4).map((note) => (
              <li key={note.id}>
                <button type="button" onClick={() => onOpen(note.id)}>
                  <span>{titleOf(note)}</span>
                  {note.review > 0 ? <small className="to-review-text">{note.review} to review</small> : <small>{timeAgo(note.updated)}</small>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** How a note starts, with the words that are wrong crossed out. */
function Opening({ meta }: { meta: NoteMeta }) {
  const [note, setNote] = useState<Note | null>(null)
  useEffect(() => {
    let current = true
    // Without the whole note, the plain first lines still show.
    fetchNote(meta.id).then((found) => current && setNote(found), () => {})
    return () => {
      current = false
    }
  }, [meta.id, meta.rev])
  const lines =
    note?.id === meta.id
      ? openingLines(note)
      : (meta.name ? meta.preview : meta.preview.slice(1)).map((line) => [{ text: line.text, isWrong: false }])
  return (
    <div className="opening">
      {lines.map((pieces, i) => (
        <p key={i}>{pieces.map(({ text, isWrong }, n) => (isWrong ? <s key={n}>{text}</s> : text))}</p>
      ))}
    </div>
  )
}

function openingLines(note: Note) {
  const blocks: JSONContent[] = []
  const collect = (node: JSONContent) => {
    if (node.type === 'paragraph' || node.type === 'heading') {
      if (textOf(node).trim()) blocks.push(node)
    } else node.content?.forEach(collect)
  }
  collect(note.doc)
  if (!note.name) blocks.shift() // the first line is already the title
  return blocks.slice(0, 3).map((block) =>
    (block.content ?? []).flatMap((node) => {
      const check = node.marks?.find((m) => m.type === 'factCheck')?.attrs?.check as Check | undefined
      const wrong = check?.verdict === 'wrong' ? check.fixes.map((f) => f.wrong) : []
      let pieces = [{ text: textOf(node), isWrong: false }]
      for (const words of wrong) {
        pieces = pieces.flatMap((piece) => {
          const at = piece.isWrong ? -1 : piece.text.indexOf(words)
          if (at < 0) return [piece]
          return [
            { text: piece.text.slice(0, at), isWrong: false },
            { text: words, isWrong: true },
            { text: piece.text.slice(at + words.length), isWrong: false },
          ]
        })
      }
      return pieces
    }),
  )
}

const SHELVES = ['All', 'Reading', 'Finished'] as const

function BooksSection(props: { books: Book[]; notes: NoteMeta[]; onOpen: (id: string) => void; onNew: () => void }) {
  const { books, notes, onOpen, onNew } = props
  const [tab, setTab] = useState<(typeof SHELVES)[number]>('All')
  const shown = books.filter((b) => tab === 'All' || b.status === tab.toLowerCase())
  return (
    <section className="panel books-panel" aria-label="Books" data-tour="books">
      <header>
        <h2>On the shelf</h2>
        {books.length > 0 && (
          <div className="tabs" role="group" aria-label="Which books">
            {SHELVES.map((name) => (
              <button key={name} type="button" aria-pressed={name === tab} onClick={() => setTab(name)}>
                {name}
              </button>
            ))}
          </div>
        )}
      </header>
      {shown.length ? (
        <Shelf books={shown} notes={notes} onOpen={onOpen} />
      ) : (
        <div className="empty">
          <p>{books.length ? 'No books here.' : 'Add a book, and your notes about it are checked against its text.'}</p>
          {!books.length && (
            <button type="button" className="pill" onClick={onNew}>
              <Icon name="plus" /> Add a book
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function ScratchPad({ text, onSave }: { text: string; onSave: Props['onScratch'] }) {
  const [value, setValue] = useState(text)
  const pending = useRef<string | null>(null)
  const timer = useRef(0)
  const save = useRef((_keepalive?: boolean) => {})
  save.current = (keepalive) => {
    clearTimeout(timer.current)
    const next = pending.current
    if (next === null) return
    pending.current = null
    onSave(next, keepalive).catch(() => {
      // Keep it for the next try, unless something newer was typed.
      pending.current ??= next
      timer.current = window.setTimeout(() => save.current(), 5000)
    })
  }
  useEffect(() => {
    const leave = () => save.current(true)
    addEventListener('pagehide', leave)
    return () => {
      removeEventListener('pagehide', leave)
      save.current()
    }
  }, [])
  return (
    <section className="panel scratch-panel" aria-label="Scratch pad">
      <h2>Scratch pad</h2>
      <textarea
        aria-label="Scratch pad"
        placeholder="Jot anything down. It saves by itself."
        maxLength={200_000}
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          pending.current = e.target.value
          clearTimeout(timer.current)
          timer.current = window.setTimeout(() => save.current(), 600)
        }}
        onBlur={() => save.current()}
      />
    </section>
  )
}
