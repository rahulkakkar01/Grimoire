import { useLayoutEffect, useRef, useState } from 'react'
import { VERDICTS, type Check, type Reference } from './checks'

interface Props {
  check: Check
  anchor: DOMRect
  takeFocus: boolean
  onReference: (reference: Reference) => void
  onReplace: () => void
  onIgnore: () => void
  onClose: () => void
}

const GAP = 8

/** What a verdict rests on. */
export function Evidence({ check, onReference }: Pick<Props, 'check' | 'onReference'>) {
  return (
    <>
      {check.reference && (
        <div className="card-reference">
          <h3>
            From {check.reference.title}, {check.reference.label}
          </h3>
          {check.reference.quote && <blockquote>{check.reference.quote}</blockquote>}
          <button type="button" className="link" onClick={() => onReference(check.reference!)}>
            Show the passage
          </button>
        </div>
      )}
      {check.basis === 'summary' && (
        <p className="card-quiet">From what the AI learned by reading this book. It didn't find an exact quote.</p>
      )}
      {check.basis === 'title' && <p className="card-quiet">From what the AI knows about this book, not from its text.</p>}
      {check.basis === 'general' && <p className="card-quiet">From general knowledge. The book didn't settle it.</p>}

      {check.sources.length > 0 ? (
        <div className="card-sources">
          <h3>{check.sources.length === 1 ? 'Source' : 'Sources'}</h3>
          <ul>
            {check.sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title}
                </a>
                <span>{new URL(source.url).hostname.replace(/^www\./, '')}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        check.verdict !== 'unsure' && !check.reference && <p className="card-quiet">No source was cited, so check this one yourself.</p>
      )}
    </>
  )
}

export function CheckCard({ check, anchor, takeFocus, onReference, onReplace, onIgnore, onClose }: Props) {
  const card = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState({ left: 0, top: 0 })
  const { label, symbol } = VERDICTS[check.verdict]

  useLayoutEffect(() => {
    const { width, height } = card.current!.getBoundingClientRect()
    const below = anchor.bottom + GAP
    const top = below + height > innerHeight - GAP ? anchor.top - height - GAP : below
    setPlace({
      left: Math.max(GAP, Math.min(anchor.left, innerWidth - width - GAP)),
      top: Math.max(GAP, top),
    })
  }, [anchor, check])

  useLayoutEffect(() => {
    if (takeFocus) card.current!.focus()
  }, [takeFocus, check.id])

  return (
    <div
      ref={card}
      className={`card card-${check.verdict}`}
      style={place}
      role="dialog"
      aria-label={`Fact-check: ${label}`}
      tabIndex={-1}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <p className="card-verdict">
        <span aria-hidden="true">{symbol}</span> {label}
      </p>
      <p>{check.explanation}</p>

      {check.correction && (
        <div className="card-correction">
          <h3>{check.verdict === 'wrong' ? 'Corrected' : 'More accurate'}</h3>
          <p>{check.correction}</p>
        </div>
      )}

      <Evidence check={check} onReference={onReference} />

      <div className="card-actions">
        {check.verdict === 'wrong' && check.fixes.length > 0 && (
          <button type="button" className="button button-main" onClick={onReplace}>
            Replace
          </button>
        )}
        <button type="button" className="button button-quiet" onClick={onIgnore}>
          Ignore
        </button>
      </div>
    </div>
  )
}
