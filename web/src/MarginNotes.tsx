import type { Editor } from '@tiptap/react'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { Evidence } from './CheckCard'
import { VERDICTS, type Check, type Reference } from './checks'

/** What was just decided, so it can be taken back until the note is edited again. */
export interface Decision {
  /** Position in the note. */
  at: number
  text: string
  undo: () => void
}

interface Props {
  editor: Editor
  checks: Check[]
  decision: Decision | null
  onReference: (reference: Reference) => void
  onReplace: (id: string) => void
  onIgnore: (id: string) => void
}

const GAP = 24

/** Marks beside the text, each level with the words it's about. */
export function MarginNotes({ editor, checks, decision, onReference, onReplace, onIgnore }: Props) {
  const margin = useRef<HTMLElement>(null)

  const arrange = useCallback(() => {
    if (!margin.current || editor.isDestroyed) return
    const top = margin.current.getBoundingClientRect().top
    const placed = [...margin.current.children].map((child) => {
      const note = child as HTMLElement
      const words = note.dataset.marginId
        ? editor.view.dom.querySelector(`[data-check-id="${note.dataset.marginId}"]`)?.getClientRects()[0]
        : editor.view.coordsAtPos(Math.min(Number(note.dataset.at), editor.state.doc.content.size))
      return { note, want: (words?.top ?? top) - top }
    })
    let free = 0
    for (const { note, want } of placed.sort((a, b) => a.want - b.want)) {
      const at = Math.max(want, free)
      note.style.top = `${at}px`
      free = at + note.offsetHeight + GAP
    }
    margin.current.style.minHeight = `${free}px`
  }, [editor])

  useLayoutEffect(arrange)
  useEffect(() => {
    const observer = new ResizeObserver(arrange)
    observer.observe(editor.view.dom)
    editor.on('update', arrange)
    return () => {
      observer.disconnect()
      editor.off('update', arrange)
    }
  }, [editor, arrange])

  return (
    <aside ref={margin} className="margin" aria-label="Facts to review">
      {checks.map((check) => {
        const wrong = check.verdict === 'wrong'
        const right = check.fixes.map((f) => f.right).filter(Boolean).join(', ') || check.correction
        const hasMore = check.sources.length > 0 || Boolean(check.reference?.quote)
        return (
          <section key={check.id} className={`margin-note card-${check.verdict}`} data-margin-id={check.id} tabIndex={-1} aria-label={VERDICTS[check.verdict].label}>
            <h3>{(wrong && right) || VERDICTS[check.verdict].label}</h3>
            <p>{check.explanation}</p>
            {hasMore ? (
              <details onToggle={arrange}>
                <summary>{check.reference?.quote ? 'See the quote' : 'See the sources'}</summary>
                <Evidence check={check} onReference={onReference} />
              </details>
            ) : (
              <Evidence check={check} onReference={onReference} />
            )}
            <div className="card-actions">
              {wrong && check.fixes.length > 0 && (
                <button type="button" className="button button-wrong" onClick={() => onReplace(check.id)}>
                  Correct it
                </button>
              )}
              <button type="button" className={wrong ? 'button button-quiet' : 'button'} onClick={() => onIgnore(check.id)}>
                {wrong ? 'Keep mine' : 'Leave it as is'}
              </button>
            </div>
          </section>
        )
      })}
      {decision && (
        <div className="margin-note margin-done" data-at={decision.at}>
          <span role="status">{decision.text}</span>
          <button type="button" className="link" onClick={decision.undo}>
            Undo
          </button>
        </div>
      )}
    </aside>
  )
}
