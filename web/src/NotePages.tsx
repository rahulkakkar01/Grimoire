import { useState } from 'react'
import { byRecent, type NoteMeta } from './library'
import { NoteCard, type NoteActions } from './NoteCard'
import type { View } from './pages'
import { searchKeys } from './Sidebar'
import { Icon, InlineInput, Menu, type IconName } from './ui'

interface NotesPageProps {
  view: View
  notes: NoteMeta[] // with the ones in Trash
  actions: NoteActions
  onView: (view: View) => void
  onNew: () => void
}

export function NotesPage({ view, notes, actions, onView, onNew }: NotesPageProps) {
  const shown = notes
    .filter((n) => Boolean(n.deleted) === (view.kind === 'trash'))
    .filter((n) => view.kind !== 'folder' || n.folder === view.name)
    .filter((n) => view.kind !== 'tag' || n.tags.includes(view.name))
    .sort(byRecent)
  const heading = view.kind === 'all' ? 'Notes' : view.kind === 'trash' ? 'Trash' : view.kind === 'tag' ? `#${view.name}` : view.name
  return (
    <div className="content">
      <header className="page-head">
        <h1>{heading}</h1>
        <div className="tabs" role="group" aria-label="Which notes">
          <button type="button" aria-pressed={view.kind !== 'trash'} onClick={() => onView({ kind: 'all' })}>
            All
          </button>
          <button type="button" aria-pressed={view.kind === 'trash'} onClick={() => onView({ kind: 'trash' })}>
            Trash
          </button>
        </div>
        {view.kind !== 'trash' && (
          <button type="button" className="pill" onClick={onNew}>
            <Icon name="plus" /> New Note
          </button>
        )}
      </header>
      {view.kind === 'trash' && <p className="page-hint">Notes here are deleted for good after 30 days.</p>}
      {shown.length ? (
        <div className="note-grid">
          {shown.map((note) => (
            <NoteCard key={note.id} note={note} actions={actions} />
          ))}
        </div>
      ) : (
        <p className="empty">{view.kind === 'trash' ? 'Trash is empty.' : 'No notes here yet.'}</p>
      )}
    </div>
  )
}

interface FoldersPageProps {
  folders: string[]
  notes: NoteMeta[]
  onOpen: (name: string) => void
  onAdd: (name: string) => void
  onRename: (name: string, to: string) => void
  onRemove: (name: string) => void
}

export function FoldersPage({ folders, notes, onOpen, onAdd, onRename, onRemove }: FoldersPageProps) {
  const [editing, setEditing] = useState<{ folder: string | null } | null>(null)
  return (
    <div className="content">
      <header className="page-head">
        <h1>Notebooks</h1>
        <button type="button" className="pill" onClick={() => setEditing({ folder: null })}>
          <Icon name="plus" /> New notebook
        </button>
      </header>
      <p className="page-hint">Group your notes. A note can be in one notebook.</p>
      <ul className="tiles">
        {editing && editing.folder === null && (
          <li>
            <InlineInput label="Notebook name" onSave={(name) => (setEditing(null), onAdd(name))} onCancel={() => setEditing(null)} />
          </li>
        )}
        {folders.map((folder) => (
          <li key={folder}>
            {editing?.folder === folder ? (
              <InlineInput
                label="Notebook name"
                value={folder}
                onSave={(name) => {
                  setEditing(null)
                  if (name) onRename(folder, name)
                }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <>
                <button type="button" className="tile" onClick={() => onOpen(folder)}>
                  <Icon name="folder" /> <span>{folder}</span> <small>{notes.filter((n) => n.folder === folder).length}</small>
                </button>
                <Menu label={`Options for ${folder}`} trigger={<Icon name="more" />} className="card-more">
                  {(close) => (
                    <>
                      <button type="button" onClick={() => (close(), setEditing({ folder }))}>
                        Rename
                      </button>
                      <button type="button" onClick={() => (close(), onRemove(folder))}>
                        Remove notebook, keep its notes
                      </button>
                    </>
                  )}
                </Menu>
              </>
            )}
          </li>
        ))}
      </ul>
      {!folders.length && !editing && <p className="empty">No notebooks yet.</p>}
    </div>
  )
}

export function TagsPage({ notes, onOpen }: { notes: NoteMeta[]; onOpen: (tag: string) => void }) {
  const tags = [...new Set(notes.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b))
  return (
    <div className="content">
      <header className="page-head">
        <h1>Tags</h1>
      </header>
      <ul className="tiles">
        {tags.map((tag) => (
          <li key={tag}>
            <button type="button" className="tile" onClick={() => onOpen(tag)}>
              <Icon name="tags" /> <span>{tag}</span> <small>{notes.filter((n) => n.tags.includes(tag)).length}</small>
            </button>
          </li>
        ))}
      </ul>
      {!tags.length && <p className="empty">No tags yet. Add them from the ⋯ menu on a note.</p>}
    </div>
  )
}

const SOON: Record<'files' | 'templates' | 'shared', { title: string; icon: IconName; text: string }> = {
  files: { title: 'Files', icon: 'files', text: 'A place for attachments. To add a book, go to Books instead.' },
  templates: { title: 'Templates', icon: 'templates', text: 'Ready-made layouts for new notes.' },
  shared: { title: 'Shared with me', icon: 'shared', text: 'Notes from other people. Your notes stay on this computer for now.' },
}

export function ComingSoon({ page }: { page: keyof typeof SOON }) {
  const { title, icon, text } = SOON[page]
  return (
    <div className="content soon">
      <Icon name={icon} />
      <h1>{title}</h1>
      <p>Coming soon. {text}</p>
    </div>
  )
}

const SHORTCUTS = [
  [searchKeys.replace(' ', '+'), 'Find a note, book, task or command'],
  ['Alt+N', 'New note'],
  ['Ctrl+Enter', 'Check the selected text'],
  ['Ctrl+.', 'Go to the next thing to review'],
  ['Ctrl+\\', 'Make the sidebar smaller or bigger'],
  ['Ctrl+Shift+F', 'Focus mode, in a note'],
  ['Ctrl+,', 'Settings'],
]

export function HelpPage() {
  return (
    <div className="content help">
      <header className="page-head">
        <h1>Help</h1>
      </header>
      <section className="panel">
        <h2>How checking works</h2>
        <p>
          Select text and choose <strong>Check</strong>, or switch on <strong>Auto-correct</strong> at the top of a note. Auto-correct
          checks each sentence once, when you finish it. It checks a sentence again only if you edit it or ask for a recheck.
        </p>
        <p>
          Wrong words are crossed out in red, and a dotted yellow line means it can't be confirmed. The reason is beside the text, or
          appears when you point at it if the window is narrow. Green is correct and fades by itself. The AI can make mistakes, so
          check anything important yourself.
        </p>
      </section>
      <section className="panel">
        <h2>Headings</h2>
        <p>
          A new note starts with an empty heading. Type your own, or keep writing and the AI adds one from your text when you pause.
          Change it in the note like any other text. If you don't want a heading, delete that line.
        </p>
      </section>
      <section className="panel">
        <h2>Notes about a book</h2>
        <p>
          Add a book under <strong>Books</strong>, then pick it at the top of a note. Facts are checked against the book first, with a
          quote you can open. With only a title, the AI uses what it knows about the book instead.
        </p>
        <p>
          The AI reads an uploaded book once, from start to end, and keeps a summary and its main points. You can use the book when that's
          done. Each check then uses those, plus the exact passages that match your text.
        </p>
      </section>
      <section className="panel">
        <h2>Shortcuts</h2>
        <dl>
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys}>
              <dt>
                <kbd>{keys}</kbd>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )
}
