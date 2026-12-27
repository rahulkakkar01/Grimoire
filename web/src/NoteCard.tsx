import { useEffect, useRef, useState } from 'react'
import { readingLabel, type Book } from './books'
import { titleOf, type Details, type NoteMeta } from './library'
import { timeAgo } from './pages'
import { Icon, InlineInput, Menu, SureButton } from './ui'

export interface NoteActions {
  folders: string[]
  books: Book[]
  onOpen: (id: string) => void
  onChange: (id: string, details: Details) => void
  onDeleteForever: (id: string) => void
}

export function NoteCard({ note, actions }: { note: NoteMeta; actions: NoteActions }) {
  const [renaming, setRenaming] = useState(false)
  const title = titleOf(note)
  const book = actions.books.find((b) => b.id === note.book)
  // Without a name of its own, the first line is already the title.
  const lines = note.name ? note.preview : note.preview.slice(1)
  return (
    <article className="note-card">
      <div className="note-card-top">
        <Icon name={book ? 'books' : note.pinned ? 'pin' : 'folder'} />
        <span title={book?.title}>{book?.title ?? note.folder ?? 'Notebook'}</span>
        <time dateTime={note.updated}>{timeAgo(note.updated)}</time>
      </div>
      {renaming ? (
        <InlineInput
          label="Note name"
          value={title}
          onSave={(name) => (setRenaming(false), actions.onChange(note.id, { name: name || null }))}
          onCancel={() => setRenaming(false)}
        />
      ) : note.deleted ? (
        <h3>{title}</h3>
      ) : (
        <h3>
          <button type="button" onClick={() => actions.onOpen(note.id)}>
            {title}
          </button>
        </h3>
      )}
      {note.review > 0 && <p className="note-card-review">{note.review} to review</p>}
      <div className="note-card-body">
        {lines.map((line, i) => (
          <p key={i} className={`line-${line.kind}`}>
            {line.text}
          </p>
        ))}
      </div>
      {note.deleted ? (
        <div className="note-card-trash">
          <button type="button" className="link" onClick={() => actions.onChange(note.id, { trashed: false })}>
            Restore
          </button>
          <SureButton
            className="link link-danger"
            label="Delete forever"
            sure="Click again to delete"
            onSure={() => actions.onDeleteForever(note.id)}
          />
        </div>
      ) : (
        <Menu label={`Options for ${title}`} trigger={<Icon name="more" />} className="card-more">
          {(close) => (
            <NoteOptions
              note={note}
              actions={actions}
              close={close}
              onRename={() => setRenaming(true)}
              onChange={(details) => actions.onChange(note.id, details)}
            />
          )}
        </Menu>
      )}
    </article>
  )
}

function NoteOptions(props: {
  note: NoteMeta
  actions: NoteActions
  close: () => void
  onRename: () => void
  onChange: (details: Details) => void
}) {
  const { note, actions, close, onRename, onChange } = props
  const [tags, setTags] = useState(note.tags.join(', '))
  const saveTags = useRef(() => {})
  saveTags.current = () => {
    const next = tags.split(',').map((t) => t.trim()).filter(Boolean)
    if (next.join() !== note.tags.join()) onChange({ tags: next.slice(0, 20) })
  }
  // However the menu closes, what was typed is kept.
  useEffect(() => () => saveTags.current(), [])
  return (
    <>
      <button type="button" onClick={() => (close(), onRename())}>
        Rename
      </button>
      <button type="button" onClick={() => (close(), onChange({ pinned: !note.pinned }))}>
        {note.pinned ? 'Unpin' : 'Pin to top'}
      </button>
      <label>
        Book
        <select value={note.book ?? ''} onChange={(e) => (close(), onChange({ book: e.target.value || null }))}>
          <option value="">None</option>
          {actions.books.map((book) => (
            <option key={book.id} value={book.id} disabled={!book.ready && book.id !== note.book}>
              {book.title}
              {!book.ready && ` (${readingLabel(book)})`}
            </option>
          ))}
        </select>
      </label>
      <label>
        Notebook
        <select value={note.folder ?? ''} onChange={(e) => (close(), onChange({ folder: e.target.value || null }))}>
          <option value="">None</option>
          {actions.folders.map((folder) => (
            <option key={folder}>{folder}</option>
          ))}
        </select>
      </label>
      <label>
        Tags, separated by commas
        <input
          className="field"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && close()}
        />
      </label>
      <button type="button" className="danger" onClick={() => (close(), onChange({ trashed: true }))}>
        Move to Trash
      </button>
    </>
  )
}
