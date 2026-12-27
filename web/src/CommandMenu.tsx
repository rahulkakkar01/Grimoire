import { useEffect, useRef, useState } from 'react'
import type { Book } from './books'
import { titleOf, type NoteMeta } from './library'
import type { Task } from './workspace'

export interface Command {
  name: string
  keys?: string
  run: () => void
}

interface Props {
  commands: Command[]
  /** Newest first. */
  notes: NoteMeta[]
  books: Book[]
  tasks: Task[]
  onOpenNote: (id: string) => void
  onOpenBook: (id: string) => void
  onOpenTasks: () => void
  onClose: () => void
}

export function CommandMenu({ commands, notes, books, tasks, onOpenNote, onOpenBook, onOpenTasks, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(0)
  useEffect(() => dialog.current!.showModal(), [])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (text: string) => words.every((word) => text.toLowerCase().includes(word))
  const items = [
    ...notes
      .filter((n) => matches(`${titleOf(n)} ${n.text} ${n.tags.join(' ')}`))
      .slice(0, words.length ? 8 : 4)
      .map((n) => ({ id: n.id, kind: 'Note', name: titleOf(n), keys: undefined, run: () => onOpenNote(n.id) })),
    ...books
      .filter((b) => words.length && matches(`${b.title} ${b.author}`))
      .slice(0, 6)
      .map((b) => ({ id: b.id, kind: 'Book', name: b.title, keys: undefined, run: () => onOpenBook(b.id) })),
    ...tasks
      .filter((t) => words.length && matches(t.title))
      .slice(0, 6)
      .map((t) => ({ id: t.id, kind: 'Task', name: t.title, keys: undefined, run: onOpenTasks })),
    ...commands.filter((c) => matches(c.name)).map((c) => ({ ...c, kind: null, id: c.name })),
  ]
  if (words.length) items.sort((a, b) => Number(!matches(a.name)) - Number(!matches(b.name)))
  const active = Math.min(picked, items.length - 1)

  useEffect(() => {
    dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active, query])

  const choose = (index: number) => {
    const item = items[index]
    if (!item) return
    dialog.current!.close() // gives focus back to the note first
    setTimeout(item.run)
  }

  return (
    <dialog
      ref={dialog}
      className="commands"
      aria-label="Find a note, book, task or command"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <input
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="command-list"
        aria-activedescendant={active >= 0 ? `command-${active}` : undefined}
        aria-label="Find a note, book, task or command"
        placeholder="Find a note, book, task or command"
        value={query}
        onChange={(e) => (setQuery(e.target.value), setPicked(0))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.preventDefault(), choose(active))
          if (e.key === 'ArrowDown') (e.preventDefault(), setPicked((active + 1) % items.length || 0))
          if (e.key === 'ArrowUp') (e.preventDefault(), setPicked((active - 1 + items.length) % items.length || 0))
        }}
      />
      <ul id="command-list" role="listbox" aria-label="Results">
        {items.map((item, i) => (
          <li
            key={item.id}
            id={`command-${i}`}
            role="option"
            aria-selected={i === active}
            onPointerMove={() => i !== active && setPicked(i)}
            onClick={() => choose(i)}
          >
            <span>{item.name}</span>
            {item.kind ? <small>{item.kind}</small> : item.keys && <kbd>{item.keys}</kbd>}
          </li>
        ))}
      </ul>
      {items.length === 0 && <p>Nothing matches. Try fewer words.</p>}
    </dialog>
  )
}
