import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const STEPS = [
  { target: 'notes', title: 'Your notes', text: 'The latest one is open at the top. Yellow means it has facts that need another look.' },
  { target: 'books', title: 'The books you take notes on', text: 'Upload a book, then pick it at the top of a note. Your facts are checked against its text.' },
  { target: 'sidebar', title: 'Find your way around', text: 'Search finds any note, book, task or command.' },
  { target: 'settings', title: 'Make it yours', text: 'Pick a background and colour, and change the font, text size and AI tone.' },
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
          {last ? 'Done' : 'Next'}
        </button>
      </div>
    </div>
  )
}
