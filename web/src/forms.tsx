import { useState, type FormEvent, type ReactNode } from 'react'
import { BOOK_FILES, readingLabel, type Book } from './books'
import { titleOf, type NoteMeta } from './library'
import { Dialog } from './ui'

/** A dialog that stays open, with the reason, if saving fails. */
function Form(props: { title: string; action: string; busyText?: string; onSubmit: () => Promise<void>; onClose: () => void; children: ReactNode }) {
  const { title, action, busyText = 'Saving…', onSubmit, onClose, children } = props
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onSubmit()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
      setBusy(false)
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit}>
        {children}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="pill pill-main" disabled={busy}>
          {busy ? busyText : action}
        </button>
      </form>
    </Dialog>
  )
}

interface NewNoteProps {
  books: Book[]
  folders: string[]
  start: { book?: string; folder?: string }
  onCreate: (note: { title: string; book: string | null; folder: string | null }) => Promise<void>
  onClose: () => void
}

export function NewNoteForm({ books, folders, start, onCreate, onClose }: NewNoteProps) {
  const [title, setTitle] = useState('')
  const [book, setBook] = useState(books.find((b) => b.id === start.book && b.ready)?.id ?? '')
  const [folder, setFolder] = useState(start.folder ?? '')
  return (
    <Form
      title="New note"
      action="Start writing"
      onSubmit={() => onCreate({ title: title.trim(), book: book || null, folder: folder || null })}
      onClose={onClose}
    >
      <label>
        Title
        <input className="field" autoFocus maxLength={200} placeholder="Untitled note" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Book it's about
        <select value={book} onChange={(e) => setBook(e.target.value)}>
          <option value="">None</option>
          {books.map((b) => (
            <option key={b.id} value={b.id} disabled={!b.ready}>
              {b.title}
              {!b.ready && ` (${readingLabel(b)})`}
            </option>
          ))}
        </select>
      </label>
      {folders.length > 0 && (
        <label>
          Notebook
          <select value={folder} onChange={(e) => setFolder(e.target.value)}>
            <option value="">None</option>
            {folders.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
      )}
    </Form>
  )
}

interface BookFormProps {
  /** The book being edited, or null for a new one. */
  book: Book | null
  onSave: (book: { title: string; author: string; file: File | null }) => Promise<void>
  onClose: () => void
}

export function BookForm({ book, onSave, onClose }: BookFormProps) {
  const [title, setTitle] = useState(book?.title ?? '')
  const [author, setAuthor] = useState(book?.author ?? '')
  const [file, setFile] = useState<File | null>(null)
  return (
    <Form
      title={book ? 'Edit book' : 'New book'}
      action={book ? 'Save' : 'Add book'}
      busyText={file ? 'Reading the book…' : 'Saving…'}
      onSubmit={() => onSave({ title: title.trim(), author: author.trim(), file })}
      onClose={onClose}
    >
      {!book && (
        <label>
          PDF, EPUB or text file
          <input type="file" className="field" accept={BOOK_FILES} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <small>The AI reads the whole book once before you can use it, so its text is sent to your AI provider. A long book takes several minutes.</small>
        </label>
      )}
      <label>
        {file ? 'Title, if you want to change it' : 'Title'}
        <input className="field" required={!file} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Author
        <input className="field" maxLength={200} value={author} onChange={(e) => setAuthor(e.target.value)} />
      </label>
    </Form>
  )
}

interface NewTaskProps {
  notes: NoteMeta[]
  onCreate: (title: string, note: string | null) => Promise<void>
  onClose: () => void
}

export function NewTaskForm({ notes, onCreate, onClose }: NewTaskProps) {
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  return (
    <Form title="New task" action="Add task" onSubmit={() => onCreate(title.trim(), note || null)} onClose={onClose}>
      <label>
        Task
        <input className="field" autoFocus required pattern=".*\S.*" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        From note
        <select value={note} onChange={(e) => setNote(e.target.value)}>
          <option value="">None</option>
          {notes.map((n) => (
            <option key={n.id} value={n.id}>
              {titleOf(n)}
            </option>
          ))}
        </select>
      </label>
    </Form>
  )
}

export function NameForm({ name, onSave, onClose }: { name: string; onSave: (name: string) => Promise<void>; onClose: () => void }) {
  const [value, setValue] = useState(name)
  return (
    <Form title="What should Grimoire call you?" action="Save" onSubmit={() => onSave(value.trim())} onClose={onClose}>
      <label>
        Name
        <input className="field" autoFocus maxLength={60} value={value} onChange={(e) => setValue(e.target.value)} />
        <small>Only used for the greeting. It stays on this computer.</small>
      </label>
    </Form>
  )
}
