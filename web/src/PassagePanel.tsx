import { useEffect, useRef, useState } from 'react'
import { fetchPassage, type PassageText } from './books'
import type { Reference } from './checks'
import { IconButton } from './ui'

/** The text of the book around a reference, with the quote marked. */
export function PassagePanel({ reference, onClose }: { reference: Reference; onClose: () => void }) {
  const [passage, setPassage] = useState<PassageText | null>(null)
  const [error, setError] = useState<string | null>(null)
  const quote = useRef<HTMLElement>(null)

  useEffect(() => {
    let current = true
    setPassage(null)
    setError(null)
    fetchPassage(reference).then(
      (found) => current && setPassage(found),
      (e: Error) => current && setError(e.message),
    )
    return () => {
      current = false
    }
  }, [reference])
  useEffect(() => {
    // Newer browsers return a promise here, which React must not take for a cleanup function.
    quote.current?.scrollIntoView({ block: 'center' })
  }, [passage])

  const at = passage && reference.quote ? passage.text.indexOf(reference.quote) : -1
  const end = at + (reference.quote?.length ?? 0)
  return (
    <aside className="draft passage" aria-label="Passage from the book">
      <header>
        <h2>{passage?.title ?? reference.title}</h2>
        <IconButton icon="close" label="Close the passage" onClick={onClose} />
      </header>
      <p className="draft-scope">{passage?.label ?? reference.label}</p>
      <div className="draft-body" tabIndex={0}>
        {error && <p className="draft-error">{error}</p>}
        {!passage && !error && <p>Opening the passage…</p>}
        {passage && (
          <p>
            {passage.cut_before && '… '}
            {at < 0 ? (
              passage.text
            ) : (
              <>
                {passage.text.slice(0, at)}
                <mark ref={quote}>{passage.text.slice(at, end)}</mark>
                {passage.text.slice(end)}
              </>
            )}
            {passage.cut_after && ' …'}
          </p>
        )}
      </div>
    </aside>
  )
}
