import { useEffect, useRef, useState } from 'react'
import { BookTile } from './BookPages'
import type { Book } from './books'
import { byRecent, type NoteMeta } from './library'
import { NoteCard, type NoteActions } from './NoteCard'
import { TaskList, type TaskActions } from './Tasks'
import { Icon, type IconName } from './ui'
import type { Task } from './workspace'

interface Props {
  name: string
  notes: NoteMeta[]
  tasks: Task[]
  scratch: string
  noteActions: NoteActions
  taskActions: TaskActions
  onOpenBook: (id: string) => void
  onNew: (what: 'note' | 'book' | 'task') => void
  onScratch: (text: string, keepalive?: boolean) => Promise<void>
}

export function Overview(props: Props) {
  const { notes, noteActions, onNew } = props
  return (
    <div className="content overview">
      <Header name={props.name} onNew={onNew} />
      <NotesSection notes={notes} actions={noteActions} />
      <BooksSection books={noteActions.books} notes={notes} onOpen={props.onOpenBook} onNew={() => onNew('book')} />
      <div className="pair">
        <TasksCard tasks={props.tasks} actions={props.taskActions} onNew={() => onNew('task')} />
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
  const pills: { what: 'note' | 'book' | 'task'; label: string; icon: IconName }[] = [
    { what: 'note', label: 'New Note', icon: 'notes' },
    { what: 'book', label: 'New Book', icon: 'books' },
    { what: 'task', label: 'New Task', icon: 'tasks' },
  ]
  return (
    <header className="greeting">
      <div>
        <h1>
          {greeting(now.getHours())}
          {name && `, ${name}`} <span aria-hidden="true">👋</span>
        </h1>
        <p>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      </div>
      <div className="pills">
        {pills.map(({ what, label, icon }) => (
          <button key={what} type="button" className="pill" onClick={() => onNew(what)}>
            <Icon name={icon} /> {label}
          </button>
        ))}
      </div>
    </header>
  )
}

/** The small text tabs at the top right of a section. */
function Tabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: readonly T[]; value: T; onChange: (tab: T) => void }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {tabs.map((tab) => (
        <button key={tab} type="button" aria-pressed={tab === value} onClick={() => onChange(tab)}>
          {tab}
        </button>
      ))}
    </div>
  )
}

function NotesSection({ notes, actions }: { notes: NoteMeta[]; actions: NoteActions }) {
  const [tab, setTab] = useState<'Recents' | 'Suggested'>('Recents')
  const shown = notes.filter((n) => tab === 'Recents' || n.review > 0).sort(byRecent).slice(0, 12)
  return (
    <section className="panel notes-panel" aria-label="Notes" data-tour="notes">
      <header>
        <h2>Notes</h2>
        <Tabs label="Which notes" tabs={['Recents', 'Suggested']} value={tab} onChange={setTab} />
      </header>
      {shown.length ? (
        <div className="row-scroll">
          {shown.map((note) => (
            <NoteCard key={note.id} note={note} actions={actions} />
          ))}
        </div>
      ) : (
        <p className="empty">
          {tab === 'Recents' ? 'Your notes will appear here.' : 'Nothing to review. Notes with wrong or unconfirmed facts show up here.'}
        </p>
      )}
    </section>
  )
}

function BooksSection(props: { books: Book[]; notes: NoteMeta[]; onOpen: (id: string) => void; onNew: () => void }) {
  const { books, notes, onOpen, onNew } = props
  const [tab, setTab] = useState<'Reading' | 'Finished' | 'All'>('Reading')
  const shown = books.filter((b) => tab === 'All' || b.status === tab.toLowerCase())
  return (
    <section className="panel books-panel" aria-label="Books" data-tour="books">
      <header>
        <h2>Books</h2>
        <Tabs label="Which books" tabs={['Reading', 'Finished', 'All']} value={tab} onChange={setTab} />
      </header>
      {shown.length ? (
        <div className="row-scroll">
          {shown.map((book) => (
            <BookTile key={book.id} book={book} notes={notes} onOpen={onOpen} />
          ))}
        </div>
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

function TasksCard({ tasks, actions, onNew }: { tasks: Task[]; actions: TaskActions; onNew: () => void }) {
  return (
    <section className="panel tasks-panel" aria-label="Tasks">
      <header>
        <h2>Tasks</h2>
        <button type="button" className="tab-button" onClick={onNew}>
          <Icon name="plus" /> Add task
        </button>
      </header>
      <TaskList tasks={tasks} actions={actions} />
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
    <section className="panel scratch-panel" aria-label="Scratch Pad">
      <header>
        <h2>Scratch Pad</h2>
      </header>
      <textarea
        aria-label="Scratch Pad"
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
