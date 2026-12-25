import { useEffect, useRef, useState } from 'react'
import { byRecent, titleOf, type NoteMeta } from './library'

export interface Command {
  name: string
  keys?: string
  run: () => void
}

interface Props {
  commands: Command[]
  notes: NoteMeta[]
  onOpenNote: (id: string) => void
  onClose: () => void
}

export function CommandMenu({ commands, notes, onOpenNote, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(0)
  useEffect(() => dialog.current!.showModal(), [])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (text: string) => words.every((word) => text.toLowerCase().includes(word))
  const items = [
    ...commands.filter((c) => matches(c.name)).map((c) => ({ ...c, group: 'Commands', id: c.name })),
    ...notes
      .filter((n) => !n.deleted && matches(`${titleOf(n)} ${n.text}`))
      .sort(byRecent)
      .slice(0, 8)
      .map((n) => ({ id: n.id, group: 'Notes', name: titleOf(n), keys: undefined, run: () => onOpenNote(n.id) })),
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
      aria-label="Find a note or command"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <input
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="command-list"
        aria-activedescendant={active >= 0 ? `command-${active}` : undefined}
        aria-label="Find a note or command"
        placeholder="Find a note or command"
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
            {item.group === 'Notes' ? <small>Note</small> : item.keys && <kbd>{item.keys}</kbd>}
          </li>
        ))}
      </ul>
      {items.length === 0 && <p>Nothing matches. Try fewer words.</p>}
    </dialog>
  )
}
