import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronsUpDown,
  CircleCheck,
  CircleQuestionMark,
  Ellipsis,
  Files,
  FileText,
  House,
  LayoutTemplate,
  Maximize,
  Menu as MenuIcon,
  Notebook,
  PanelLeft,
  Pin,
  Plus,
  Search,
  Settings,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const ICONS = {
  sidebar: PanelLeft,
  plus: Plus,
  search: Search,
  more: Ellipsis,
  settings: Settings,
  home: House,
  notes: FileText,
  books: BookOpen,
  tasks: CircleCheck,
  files: Files,
  templates: LayoutTemplate,
  folder: Notebook,
  tags: Tag,
  shared: Users,
  help: CircleQuestionMark,
  trash: Trash2,
  pin: Pin,
  close: X,
  check: Check,
  focus: Maximize,
  spark: Sparkles,
  updown: ChevronsUpDown,
  menu: MenuIcon,
  upload: Upload,
  back: ChevronLeft,
}

export type IconName = keyof typeof ICONS

export function Icon({ name }: { name: IconName }) {
  const Shape = ICONS[name]
  return <Shape className="icon" strokeWidth={1.7} aria-hidden="true" />
}

/** For pages without the sidebar. */
export const BackLink = () => (
  <a className="back-link" href="#/overview">
    <Icon name="back" /> Overview
  </a>
)

export function IconButton(props: {
  icon: IconName
  label: string
  keys?: string
  pressed?: boolean
  onClick: () => void
}) {
  const { icon, label, keys, pressed, onClick } = props
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      aria-pressed={pressed}
      title={keys ? `${label} (${keys})` : label}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  )
}

/** A button that opens a small panel. Closes on Escape, or when something else is pressed. */
export function Menu(props: {
  label: string
  trigger: ReactNode
  className: string
  children: (close: () => void) => ReactNode
}) {
  const { label, trigger, className, children } = props
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState({ left: 0, top: 0 })
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open) return
    const anchor = button.current!.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = panel.current!
    const below = anchor.bottom + 4
    setPlace({
      left: Math.max(8, Math.min(anchor.left, innerWidth - width - 8)),
      top: below + height > innerHeight - 8 ? Math.max(8, anchor.top - height - 4) : below,
    })
    panel.current!.querySelector<HTMLElement>('button, input, select')?.focus({ preventScroll: true })
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    addEventListener('pointerdown', onPointerDown)
    return () => removeEventListener('pointerdown', onPointerDown)
  }, [open])

  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="menu"
            role="group"
            aria-label={label}
            style={place}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.stopPropagation()
              setOpen(false)
              button.current?.focus()
            }}
          >
            {children(() => setOpen(false))}
          </div>,
          document.body,
        )}
    </>
  )
}

/** A text box that saves on Enter or when left, and gives up on Escape. */
export function InlineInput(props: { label: string; value?: string; onSave: (value: string) => void; onCancel: () => void }) {
  const { label, value = '', onSave, onCancel } = props
  const input = useRef<HTMLInputElement>(null)
  const finished = useRef(false)
  useEffect(() => input.current?.select(), [])
  const finish = (save: boolean) => {
    if (finished.current) return
    finished.current = true
    const next = input.current!.value.trim()
    if (save && next !== value) onSave(next)
    else onCancel()
  }
  return (
    <input
      ref={input}
      className="field"
      aria-label={label}
      placeholder={label}
      defaultValue={value}
      maxLength={60}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
    />
  )
}

/** A centred form. Closes on Escape or a click outside. */
/** The cat on a book. Drawn on a 16 pixel grid, so sizes that are multiples of 16 stay sharp. */
export const Logo = ({ size }: { size: number }) => <img className="logo" src="/logo.svg" alt="" width={size} height={size} />

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])
  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-label={title}
      onClose={onClose}
      onPointerDown={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <IconButton icon="close" label="Close" onClick={() => dialog.current!.close()} />
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** Asks for a second click before doing something that can't be undone. */
export function SureButton({ label, sure, className, onSure }: { label: string; sure: string; className: string; onSure: () => void }) {
  const [asking, setAsking] = useState(false)
  return (
    <button type="button" className={className} onBlur={() => setAsking(false)} onClick={() => (asking ? onSure() : setAsking(true))}>
      {asking ? sure : label}
    </button>
  )
}