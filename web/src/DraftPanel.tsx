import type { JSONContent } from '@tiptap/core'
import { useState, type ReactNode } from 'react'
import type { WritingAction } from './api'
import { textToBlocks } from './noteText'
import { CHOICES, type Settings } from './settings'
import { nameOf } from './SettingsPanel'

export interface Draft {
  id: string
  action: WritingAction
  scope: 'note' | 'selection'
  /** What was sent, so it can be tried again. */
  source: string
  text: string | null
  error: string | null
}

interface Props {
  draft: Draft
  depth: Settings['depth']
  onRetry: (depth: Settings['depth']) => void
  onInsert: () => void
  onReplace: () => void
  onDiscard: () => void
}

const WORDS: Record<WritingAction, { title: string; working: string }> = {
  summarise: { title: 'Summary', working: 'Summarising…' },
  rewrite: { title: 'Clearer version', working: 'Rewriting…' },
  expand: { title: 'Expanded version', working: 'Expanding…' },
  prettify: { title: 'Prettified version', working: 'Prettifying…' },
}

const inline = (node: JSONContent): ReactNode =>
  (node.content ?? []).map((child, i) =>
    child.text === undefined ? <span key={i}>{inline(child)}</span> : child.marks ? <strong key={i}>{child.text}</strong> : child.text,
  )

function Block({ node }: { node: JSONContent }) {
  if (node.type === 'heading') return node.attrs!.level === 1 ? <h3>{inline(node)}</h3> : <h4>{inline(node)}</h4>
  if (node.type === 'paragraph') return <p>{inline(node)}</p>
  const items = node.content!.map((item, i) => <li key={i}>{inline(item)}</li>)
  return node.type === 'orderedList' ? <ol>{items}</ol> : <ul>{items}</ul>
}

export function DraftPanel({ draft, depth, onRetry, onInsert, onReplace, onDiscard }: Props) {
  const { title, working } = WORDS[draft.action]
  const [nextDepth, setNextDepth] = useState(depth)
  const busy = draft.text === null && !draft.error
  return (
    <aside className="draft" aria-label={title}>
      <h2>{title}</h2>
      <p className="draft-scope">{draft.scope === 'note' ? 'Of the whole note' : 'Of the text you selected'}</p>
      {draft.action === 'expand' && (
        <div className="depth">
          <label className="slider">
            <span>
              How much to add <output>{nameOf(nextDepth)}</output>
            </span>
            <input
              type="range"
              min={0}
              max={CHOICES.depth.length - 1}
              value={CHOICES.depth.indexOf(nextDepth)}
              aria-valuetext={nameOf(nextDepth)}
              onChange={(e) => setNextDepth(CHOICES.depth[Number(e.target.value)])}
            />
          </label>
          <button type="button" className="button" disabled={busy} onClick={() => onRetry(nextDepth)}>
            Try again
          </button>
        </div>
      )}
      <div className="draft-body" aria-live="polite">
        {draft.error && <p className="draft-error">{draft.error}</p>}
        {busy && <p className="draft-working">{working}</p>}
        {draft.text !== null && textToBlocks(draft.text).map((node, i) => <Block key={i} node={node} />)}
      </div>
      {draft.action === 'expand' && draft.text !== null && (
        <p className="draft-warning">The AI added this from memory. Check new facts before you rely on them.</p>
      )}
      <div className="draft-actions">
        {draft.text !== null && (
          <>
            <button type="button" className="button button-main" onClick={onReplace}>
              {draft.scope === 'note' ? 'Replace note' : 'Replace selection'}
            </button>
            <button type="button" className="button" onClick={onInsert}>
              Insert below
            </button>
          </>
        )}
        <button type="button" className="button button-quiet" onClick={onDiscard}>
          {busy ? 'Cancel' : 'Discard'}
        </button>
      </div>
    </aside>
  )
}
