import { useEffect, useRef, useState } from 'react'
import { BOOK_FILES, coverUrl, fetchAbout, readingLabel, type Book } from './books'
import { byRecent, titleOf, type NoteMeta } from './library'
import { BackLink, Icon, IconButton, SureButton } from './ui'

/** Cloth, ink, and a shade of the cloth that white text can sit on. */
const COLOURS = [
  ['#c9a24b', '#1d1606', '#5e4a1f'],
  ['#2f5d50', '#eaf3ec', '#274d43'],
  ['#8fa7b8', '#101b26', '#3f5364'],
  ['#7a2e3a', '#fbede4', '#5c222d'],
  ['#2c4f7c', '#eaf1fa', '#25436a'],
  ['#a64a34', '#ffffff', '#77321f'],
  ['#d8d3c4', '#221f18', '#57503f'],
  ['#5b4a6e', '#f3edf8', '#4a3c5b'],
]

/** The same title always gets the same colours, size and star. */
export function seedOf(book: Book) {
  let seed = 7
  for (const char of book.title + book.author) seed = (seed * 31 + char.codePointAt(0)!) >>> 0
  return seed
}
export const coloursOf = (book: Book) => COLOURS[(seedOf(book) >>> 9) % COLOURS.length]

export function Star({ seed }: { seed: number }) {
  const points = 5 + ((seed >>> 3) % 7)
  const step = 2 + ((seed >>> 6) % Math.max(1, Math.floor((points - 1) / 2) - 1))
  const at = (i: number, radius: number) => {
    const angle = (i / points) * 2 * Math.PI - Math.PI / 2
    return [50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)]
  }
  return (
    <svg className="star" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
      <circle cx="50" cy="50" r="46" />
      <circle cx="50" cy="50" r="42" />
      {Array.from({ length: points }, (_, i) => {
        const [x1, y1] = at(i, 42)
        const [x2, y2] = at(i + step, 42)
        return <path key={i} d={`M${x1} ${y1}L${x2} ${y2}`} />
      })}
    </svg>
  )
}

/** The book's own cover, or one drawn from its title. */
export function Cover({ book }: { book: Book }) {
  if (book.cover) return <img className="cover" src={coverUrl(book)} alt="" />
  const [background, color] = coloursOf(book)
  return (
    <div className="cover cover-drawn" style={{ background, color }} aria-hidden="true">
      <Star seed={seedOf(book)} />
      <strong>{book.title}</strong>
    </div>
  )
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function BookTile({ book, notes, onOpen }: { book: Book; notes: NoteMeta[]; onOpen: (id: string) => void }) {
  const mine = notes.filter((n) => n.book === book.id)
  const review = mine.reduce((sum, n) => sum + n.review, 0)
  return (
    <button type="button" className="book-tile" onClick={() => onOpen(book.id)}>
      <span className="slot">
        <span className="slot-book">
          <Cover book={book} />
        </span>
      </span>
      <span className="book-tile-text">
        <strong>{book.title}</strong>
        {book.author && <span>{book.author}</span>}
        {book.ready ? <span>{count(mine.length, 'note')}</span> : <span className="to-review-text">{readingLabel(book)}</span>}
        {review > 0 && <span className="to-review-text">{review} to review</span>}
      </span>
    </button>
  )
}

export function BooksPage(props: { books: Book[]; notes: NoteMeta[]; onOpen: (id: string) => void; onNew: () => void }) {
  const { books, notes, onOpen, onNew } = props
  return (
    <div className="content">
      <header className="page-head">
        <h1>Books</h1>
        <button type="button" className="pill" onClick={onNew}>
          <Icon name="plus" /> New Book
        </button>
      </header>
      {books.length ? (
        <div className="book-grid">
          {books.map((book) => (
            <BookTile key={book.id} book={book} notes={notes} onOpen={onOpen} />
          ))}
        </div>
      ) : (
        <p className="empty">Add a book, and your notes about it are checked against its text.</p>
      )}
    </div>
  )
}

interface BookPageProps {
  book: Book
  notes: NoteMeta[]
  onOpenNote: (id: string) => void
  onSettings: () => void
  onNewNote: () => void
  onEdit: () => void
  onStatus: (status: Book['status']) => void
  onReadAgain: () => void
  onUseAnyway: () => void
  onFile: (file: File) => Promise<void>
  onRemove: () => void
}

export function BookPage(props: BookPageProps) {
  const { book, notes, onOpenNote, onSettings, onNewNote, onEdit, onStatus, onReadAgain, onUseAnyway, onFile, onRemove } = props
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const mine = notes.filter((n) => n.book === book.id).sort(byRecent)
  return (
    <div className="book-page">
      <header className="book-hero">
        <div className={book.cover ? 'book-glow has-picture' : 'book-glow'} style={{ background: coloursOf(book)[2] }} aria-hidden="true">
          {book.cover ? <img src={coverUrl(book)} alt="" /> : <Star seed={seedOf(book)} />}
        </div>
        <div className="book-bar">
          <BackLink />
          <IconButton icon="settings" label="Settings" keys="Ctrl+," onClick={onSettings} />
        </div>
        <div className="book-head">
          <Cover book={book} />
          <div>
            <h1>{book.title}</h1>
            {book.author && <p className="book-author">{book.author}</p>}
            <p className="book-source">
              {book.kind
                ? book.ready
                  ? `Notes are checked against the text of your ${book.kind === 'text' ? 'text file' : book.kind.toUpperCase()}.${book.skipped ? ` The AI couldn't read ${count(book.skipped, 'part')} of it, but exact passages from there still work.` : ''}`
                  : 'The AI is reading the whole book, so your notes have all of it to go on. You can use the book when this is done.'
                : "There's no file for this book, so checks use what the AI knows about it. Upload it to get real quotes."}
            </p>
            {!book.ready && (
              <div className="reading">
                <progress aria-label="Reading the book" value={book.progress?.[0] ?? 0} max={book.progress?.[1] ?? 1} />
                <p role="status">
                  {readingLabel(book)}
                  {book.progress && !book.problem && `, ${book.progress[0]} of ${count(book.progress[1], 'part')}`}
                </p>
                {book.problem && (
                  <>
                    <p className="form-error">{book.problem}</p>
                    <div className="book-actions">
                      <button type="button" className="pill" onClick={onReadAgain}>
                        Carry on reading
                      </button>
                      <button type="button" className="pill" onClick={onUseAnyway}>
                        Use it as it is
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="book-actions">
              <button type="button" className="pill pill-main" disabled={!book.ready} onClick={onNewNote}>
                <Icon name="plus" /> New note
              </button>
              <button type="button" className="pill" onClick={() => onStatus(book.status === 'reading' ? 'finished' : 'reading')}>
                {book.status === 'reading' ? 'Mark as finished' : 'Move back to Reading'}
              </button>
              <button type="button" className="pill" disabled={busy} onClick={() => input.current!.click()}>
                <Icon name="upload" /> {busy ? 'Reading the file…' : book.kind ? 'Replace file' : 'Upload file'}
              </button>
              <button type="button" className="pill" onClick={onEdit}>
                Edit
              </button>
              <SureButton className="pill" label="Remove" sure="Click again to remove. Notes are kept." onSure={onRemove} />
              <input
                ref={input}
                type="file"
                hidden
                accept={BOOK_FILES}
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  setBusy(true)
                  await onFile(file)
                  setBusy(false)
                }}
              />
            </div>
          </div>
        </div>
      </header>
      <main className="panel book-body">
        {book.kind && book.ready && <About key={book.kind + book.cover} id={book.id} />}
        <section>
          <h2>Your notes</h2>
          {mine.length ? (
            <ul className="book-notes">
              {mine.map((note) => (
                <li key={note.id}>
                  <button type="button" onClick={() => onOpenNote(note.id)}>
                    <span>{titleOf(note)}</span>
                    {note.review > 0 ? <small className="to-review-text">{note.review} to review</small> : <small>Nothing to review</small>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="book-none">No notes about this book yet.</p>
          )}
        </section>
      </main>
    </div>
  )
}

/** What the AI learned when it read the book. */
function About({ id }: { id: string }) {
  const [about, setAbout] = useState<{ summary: string[]; points: string[] } | null>(null)
  useEffect(() => {
    let current = true
    // The page is complete without this, so a failure only leaves it out.
    fetchAbout(id).then((found) => current && setAbout(found), () => {})
    return () => {
      current = false
    }
  }, [id])
  if (!about?.summary.length) return null
  const [first, ...rest] = about.summary
  return (
    <section className="about">
      <h2>What it’s about</h2>
      <p>{first}</p>
      {rest.length > 0 && (
        <details>
          <summary>Read the rest of the summary</summary>
          {rest.map((part, i) => (
            <p key={i}>{part}</p>
          ))}
        </details>
      )}
      {about.points.length > 0 && (
        <ul>
          {about.points.map((point, i) => (
            <li key={i}>{point}</li>
          ))}
        </ul>
      )}
      <small>Written by the AI when it read the book.</small>
    </section>
  )
}
