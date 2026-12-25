import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const STEPS = [
  { target: 'sidebar', title: 'Your notes live here', text: 'Search them, pin them, and sort them with folders and tags.' },
  { target: 'note', title: 'Select text to use the AI', text: 'A menu appears with Check, Summarise, Rewrite, Expand and Prettify.' },
  { target: 'mode', title: 'Let it correct as you write', text: 'Auto-correct fixes spelling by itself. For wrong facts, it asks you first.' },
  { target: 'settings', title: 'Make it yours', text: 'Change the theme, font, colours and AI tone. Press Ctrl+K to find any command.' },
]

export function Tour({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0)
  const [place, setPlace] = useState({ left: 0, top: 0 })
  const card = useRef<HTMLDivElement>(null)
  const { target, title, text } = STEPS[step]
  const last = step === STEPS.length - 1

  useLayoutEffect(() => {
    const element = document.querySelector(`[data-tour="${target}"]`)
    const position = () => {
      const { offsetWidth: width, offsetHeight: height } = card.current!
      const box = element?.getBoundingClientRect() ?? new DOMRect(innerWidth / 2 - width / 2, innerHeight / 3, 0, 0)
      const tall = box.height > innerHeight / 2
      const left = tall && target === 'sidebar' ? box.right + 12 : tall ? box.left + box.width / 2 - width / 2 : box.left
      const top = tall ? innerHeight / 3 : box.bottom + 12
      setPlace({
        left: Math.max(12, Math.min(left, innerWidth - width - 12)),
        top: Math.max(12, Math.min(top, innerHeight - height - 12)),
      })
    }
    position()
    element?.classList.add('tour-target')
    addEventListener('resize', position)
    return () => {
      element?.classList.remove('tour-target')
      removeEventListener('resize', position)
    }
  }, [target])

  useEffect(() => card.current?.focus(), [step])

  return (
    <div
      ref={card}
      className="tour"
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      style={place}
      onKeyDown={(e) => e.key === 'Escape' && onDone()}
    >
      <h2>{title}</h2>
      <p>{text}</p>
      <div>
        <small>
          {step + 1} of {STEPS.length}
        </small>
        {!last && (
          <button type="button" className="button button-quiet" onClick={onDone}>
            Skip tour
          </button>
        )}
        <button type="button" className="button button-main" onClick={() => (last ? onDone() : setStep(step + 1))}>
          {last ? 'Start writing' : 'Next'}
        </button>
      </div>
    </div>
  )
}
