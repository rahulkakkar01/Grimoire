import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const PATHS = {
  sidebar: 'M4 5h16v14H4zM10 5v14',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l4 4',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  notes: 'M6 4h12v16H6zM9 9h6M9 13h6',
  folder: 'M4 6h6l2 2h8v11H4z',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  close: 'M6 6l12 12M18 6 6 18',
  focus: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  spark: 'M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z',
}

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

export function IconButton(props: {
  icon: keyof typeof PATHS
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
