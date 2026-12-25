import { useState } from 'react'
import { byRecent, excerptOf, titleOf, type Details, type Library, type NoteMeta } from './library'
import { Icon, IconButton, InlineInput, Menu } from './ui'

export type View = { kind: 'all' } | { kind: 'folder'; name: string } | { kind: 'tag'; name: string } | { kind: 'trash' }

interface Props {
  library: Library
  currentId: string | null
  view: View
  onView: (view: View) => void
  onOpen: (id: string) => void
  onNew: () => void
  onHide: () => void
  onChange: (id: string, details: Details) => void
  onDeleteForever: (id: string) => void
  onAddFolder: (name: string) => void
  onRenameFolder: (name: string, to: string) => void
  onRemoveFolder: (name: string) => void
}

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

function when(iso: string) {
  const date = new Date(iso)
  return (date.toDateString() === new Date().toDateString() ? time : day).format(date)
}

export function Sidebar(props: Props) {
  const { library, currentId, view, onView } = props
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string | null>(null) // a folder name, a note id, or 'new'

  const live = library.notes.filter((n) => !n.deleted)
  const trash = library.notes.filter((n) => n.deleted)
  const tags = [...new Set(live.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b))
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (view.kind === 'trash' ? trash : live)
    .filter((n) => view.kind !== 'folder' || n.folder === view.name)
    .filter((n) => view.kind !== 'tag' || n.tags.includes(view.name))
    .filter((n) => {
      const haystack = `${titleOf(n)} ${n.text} ${n.tags.join(' ')}`.toLowerCase()
      return words.every((word) => haystack.includes(word))
    })
    .sort(byRecent)
  const heading = view.kind === 'all' ? 'All notes' : view.kind === 'trash' ? 'Trash' : view.kind === 'tag' ? `#${view.name}` : view.name

  const isView = (kind: View['kind'], name?: string) => view.kind === kind && (!name || ('name' in view && view.name === name))

  return (
    <nav className="sidebar" aria-label="Notes" data-tour="sidebar">
      <div className="sidebar-top">
        <h1>Grimoire</h1>
        <IconButton icon="plus" label="New note" keys="Alt+N" onClick={props.onNew} />
        <IconButton icon="sidebar" label="Hide sidebar" keys="Ctrl+\" onClick={props.onHide} />
      </div>
      <label className="search">
        <Icon name="search" />
        <input type="search" placeholder="Search notes" aria-label="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>

      <ul className="places">
        <li>
          <button type="button" className="place" aria-current={isView('all')} onClick={() => onView({ kind: 'all' })}>
            <Icon name="notes" /> <span>All notes</span> <small>{live.length}</small>
          </button>
        </li>
        {library.folders.map((folder) => (
          <li key={folder}>
            {editing === folder ? (
              <InlineInput
                label="Folder name"
                value={folder}
                onSave={(name) => {
                  setEditing(null)
                  if (name) props.onRenameFolder(folder, name)
                }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <>
                <button
                  type="button"
                  className="place"
                  aria-current={isView('folder', folder)}
                  onClick={() => onView({ kind: 'folder', name: folder })}
                >
                  <Icon name="folder" /> <span>{folder}</span> <small>{live.filter((n) => n.folder === folder).length}</small>
                </button>
                <Menu label={`Options for ${folder}`} trigger={<Icon name="more" />} className="row-more">
                  {(close) => (
                    <>
                      <button type="button" onClick={() => (close(), setEditing(folder))}>
                        Rename
                      </button>
                      <button type="button" onClick={() => (close(), props.onRemoveFolder(folder))}>
                        Remove folder, keep its notes
                      </button>
                    </>
                  )}
                </Menu>
              </>
            )}
          </li>
        ))}
        <li>
          {editing === 'new' ? (
            <InlineInput
              label="Folder name"
              onSave={(name) => (setEditing(null), props.onAddFolder(name))}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <button type="button" className="place place-add" onClick={() => setEditing('new')}>
              <Icon name="plus" /> <span>New folder</span>
            </button>
          )}
        </li>
        <li>
          <button type="button" className="place" aria-current={isView('trash')} onClick={() => onView({ kind: 'trash' })}>
            <Icon name="trash" /> <span>Trash</span> {trash.length > 0 && <small>{trash.length}</small>}
          </button>
        </li>
      </ul>

      {tags.length > 0 && (
        <div className="tags" role="group" aria-label="Filter by tag">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              className="tag"
              aria-pressed={isView('tag', tag)}
              onClick={() => onView(isView('tag', tag) ? { kind: 'all' } : { kind: 'tag', name: tag })}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      <h2>{heading}</h2>
      {view.kind === 'trash' && <p className="sidebar-hint">Notes here are deleted for good after 30 days.</p>}
      <ul className="note-list">
        {shown.map((note) => (
          <li key={note.id} className={note.id === currentId ? 'row row-current' : 'row'}>
            {editing === note.id ? (
              <InlineInput
                label="Note name"
                value={titleOf(note)}
                onSave={(name) => (setEditing(null), props.onChange(note.id, { name: name || null }))}
                onCancel={() => setEditing(null)}
              />
            ) : view.kind === 'trash' ? (
              <TrashedNote note={note} {...props} />
            ) : (
              <>
                <button
                  type="button"
                  className="row-open"
                  aria-current={note.id === currentId}
                  onClick={() => props.onOpen(note.id)}
                >
                  <strong>
                    {note.pinned && <Icon name="pin" />}
                    {titleOf(note)}
                  </strong>
                  <span>
                    <time dateTime={note.updated}>{when(note.updated)}</time> {excerptOf(note)}
                  </span>
                </button>
                <Menu label={`Options for ${titleOf(note)}`} trigger={<Icon name="more" />} className="row-more">
                  {(close) => (
                    <NoteOptions
                      note={note}
                      folders={library.folders}
                      close={close}
                      onRename={() => setEditing(note.id)}
                      onChange={(details) => props.onChange(note.id, details)}
                    />
                  )}
                </Menu>
              </>
            )}
          </li>
        ))}
      </ul>
      {shown.length === 0 && (
        <p className="sidebar-hint">
          {words.length ? 'No notes match your search.' : view.kind === 'trash' ? 'Trash is empty.' : 'No notes here yet.'}
        </p>
      )}
    </nav>
  )
}

function TrashedNote({ note, onChange, onDeleteForever }: Props & { note: NoteMeta }) {
  const [sure, setSure] = useState(false)
  return (
    <div className="trashed">
      <strong>{titleOf(note)}</strong>
      <div>
        <button type="button" className="link" onClick={() => onChange(note.id, { trashed: false })}>
          Restore
        </button>
        <button type="button" className="link link-danger" onClick={() => (sure ? onDeleteForever(note.id) : setSure(true))}>
          {sure ? 'Click again to delete for good' : 'Delete forever'}
        </button>
      </div>
    </div>
  )
}

function NoteOptions(props: {
  note: NoteMeta
  folders: string[]
  close: () => void
  onRename: () => void
  onChange: (details: Details) => void
}) {
  const { note, folders, close, onRename, onChange } = props
  const [tags, setTags] = useState(note.tags.join(', '))
  const saveTags = () => {
    const next = tags.split(',').map((t) => t.trim()).filter(Boolean)
    if (next.join() !== note.tags.join()) onChange({ tags: next.slice(0, 20) })
  }
  return (
    <>
      <button type="button" onClick={() => (close(), onRename())}>
        Rename
      </button>
      <button type="button" onClick={() => (close(), onChange({ pinned: !note.pinned }))}>
        {note.pinned ? 'Unpin' : 'Pin to top'}
      </button>
      <label>
        Folder
        <select value={note.folder ?? ''} onChange={(e) => (close(), onChange({ folder: e.target.value || null }))}>
          <option value="">None</option>
          {folders.map((folder) => (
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
          onBlur={saveTags}
          onKeyDown={(e) => e.key === 'Enter' && (saveTags(), close())}
        />
      </label>
      <button type="button" className="danger" onClick={() => (close(), onChange({ trashed: true }))}>
        Move to Trash
      </button>
    </>
  )
}
