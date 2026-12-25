import { useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { WritingAction } from './api'
import { Icon } from './ui'

export const WRITING: { action: WritingAction; name: string }[] = [
  { action: 'summarise', name: 'Summarise' },
  { action: 'rewrite', name: 'Rewrite' },
  { action: 'expand', name: 'Expand' },
  { action: 'prettify', name: 'Prettify' },
]

/** Title, bold, lists and so on, for the popup or the top bar. */
export function FormatButtons({ editor }: { editor: Editor }) {
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      title: editor.isActive('heading', { level: 1 }),
      heading: editor.isActive('heading', { level: 2 }),
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      bullets: editor.isActive('bulletList'),
      numbers: editor.isActive('orderedList'),
    }),
  })
  const run = () => editor.chain().focus()
  const formats = [
    { name: 'Title', sign: 'T', on: active.title, act: () => run().toggleHeading({ level: 1 }).run() },
    { name: 'Heading', sign: 'H', on: active.heading, act: () => run().toggleHeading({ level: 2 }).run() },
    { name: 'Bold', sign: 'B', on: active.bold, act: () => run().toggleBold().run() },
    { name: 'Italic', sign: 'I', on: active.italic, act: () => run().toggleItalic().run() },
    { name: 'Bullets', sign: '•', on: active.bullets, act: () => run().toggleBulletList().run() },
    { name: 'Numbers', sign: '1.', on: active.numbers, act: () => run().toggleOrderedList().run() },
  ]
  return (
    <div className="formats" role="group" aria-label="Formatting" onMouseDown={(e) => e.preventDefault()}>
      {formats.map(({ name, sign, on, act }) => (
        <button
          key={name}
          type="button"
          className={`tool tool-${name.toLowerCase()}`}
          aria-label={name}
          title={name}
          aria-pressed={on}
          onClick={act}
        >
          {sign}
        </button>
      ))}
    </div>
  )
}

interface SelectionMenuProps {
  editor: Editor
  showFormats: boolean
  onCheck: () => void
  onWrite: (action: WritingAction) => void
}

/** Appears beside selected text. */
export function SelectionMenu({ editor, showFormats, onCheck, onWrite }: SelectionMenuProps) {
  const [anchor, setAnchor] = useState<{ left: number; top: number; bottom: number } | null>(null)
  const [place, setPlace] = useState({ left: 0, top: 0 })
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let selecting = false
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (editor.isDestroyed) return
        const { empty, from, to } = editor.state.selection
        const inUse = editor.isFocused || menu.current?.contains(document.activeElement)
        if (empty || selecting || !inUse || !editor.state.doc.textBetween(from, to, ' ').trim()) return setAnchor(null)
        const start = editor.view.coordsAtPos(from)
        const end = editor.view.coordsAtPos(to, -1)
        const oneLine = Math.abs(start.top - end.top) < 4
        setAnchor({ left: oneLine ? (start.left + end.left) / 2 : start.left + 80, top: start.top, bottom: end.bottom })
      })
    }
    const down = (e: PointerEvent) => {
      if (!editor.view.dom.contains(e.target as Node)) return
      selecting = true
      update()
    }
    const up = () => {
      selecting = false
      update()
    }
    const events = ['selectionUpdate', 'focus', 'blur', 'update'] as const
    events.forEach((name) => editor.on(name, update))
    addEventListener('pointerdown', down)
    addEventListener('pointerup', up)
    addEventListener('scroll', update, { passive: true, capture: true })
    addEventListener('resize', update)
    return () => {
      cancelAnimationFrame(frame)
      events.forEach((name) => editor.off(name, update))
      removeEventListener('pointerdown', down)
      removeEventListener('pointerup', up)
      removeEventListener('scroll', update, { capture: true })
      removeEventListener('resize', update)
    }
  }, [editor])

  useLayoutEffect(() => {
    if (!anchor || !menu.current) return
    const { offsetWidth: width, offsetHeight: height } = menu.current
    const above = anchor.top - height - 8
    setPlace({
      left: Math.max(8, Math.min(anchor.left - width / 2, innerWidth - width - 8)),
      top: above > 60 ? above : Math.min(anchor.bottom + 8, innerHeight - height - 8),
    })
  }, [anchor, showFormats])

  if (!anchor) return null
  return (
    <div
      ref={menu}
      className="selection-menu"
      role="toolbar"
      aria-label="Selected text"
      style={place}
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => e.key === 'Escape' && editor.commands.focus()}
    >
      {showFormats && <FormatButtons editor={editor} />}
      <div className="ai-actions">
        <button type="button" className="tool tool-ai" title="Check the facts (Ctrl+Enter)" onClick={onCheck}>
          <Icon name="spark" /> Check
        </button>
        {WRITING.map(({ action, name }) => (
          <button key={action} type="button" className="tool" onClick={() => onWrite(action)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}
