import { Extension, Mark } from '@tiptap/core'
import type { Mark as PMMark, Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { keyOf, splitSentences, type Sentence } from './autoCheck'

export type Verdict = 'correct' | 'wrong' | 'unsure'

export interface Fix {
  wrong: string
  right: string
  kind?: 'fact' | 'language'
}

export interface CheckResult {
  verdict: Verdict
  explanation: string
  correction: string | null
  fixes: Fix[]
  sources: { title: string; url: string }[]
  /** False for opinions, plans and other text with no facts in it. */
  checkable?: boolean
  /** In a note about a book: whether this rests on its text, on what the AI knows about it, or on general knowledge. */
  basis?: 'book' | 'summary' | 'title' | 'general' | null
  reference?: Reference | null
}

/** A place in an uploaded book. */
export interface Reference {
  book: string
  title: string
  label: string
  section: number
  start: number
  quote: string | null
}

/** A result as stored in the note, with the exact text it applies to. */
export interface Check extends CheckResult {
  id: string
  checkedText: string
}

export interface PlacedCheck {
  check: Check
  mark: PMMark
  from: number
  to: number
}

export const VERDICTS: Record<Verdict, { label: string; symbol: string }> = {
  correct: { label: 'Correct', symbol: '✓' },
  wrong: { label: 'Wrong', symbol: '✗' },
  unsure: { label: "Can't confirm", symbol: '?' },
}

/** Text of a range, plus the document position of each character (-1 for line breaks between blocks). */
export function readRange(doc: PMNode, from: number, to: number) {
  let text = ''
  const positions: number[] = []
  let firstBlock = true
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) {
      if (!firstBlock) {
        text += '\n'
        positions.push(-1)
      }
      firstBlock = false
    } else if (node.isText) {
      const start = Math.max(from, pos)
      const end = Math.min(to, pos + node.nodeSize)
      text += node.text!.slice(start - pos, end - pos)
      for (let p = start; p < end; p++) positions.push(p)
    } else if (node.type.name === 'hardBreak') {
      text += '\n'
      positions.push(-1)
    }
  })
  return { text, positions }
}

/** The same range without surrounding blank space, or null if nothing is left. */
export function trimRange(doc: PMNode, from: number, to: number) {
  const { text: raw, positions } = readRange(doc, from, to)
  const text = raw.trim()
  if (!text) return null
  const start = raw.indexOf(text)
  return { text, from: positions[start], to: positions[start + text.length - 1] + 1 }
}

type Piece = { key: string; text: string; from: number; to: number; until: number; ended: boolean }
const pieces = new WeakMap<PMNode, Piece[]>() // paragraphs never change, they get replaced

function piecesOf(paragraph: PMNode): Piece[] {
  let found = pieces.get(paragraph)
  if (!found) {
    const { text, positions } = readRange(paragraph, 0, paragraph.content.size)
    const parts = splitSentences(text)
    found = parts.map(({ start, end, until, ended }) => {
      const sentence = text.slice(start, end)
      return {
        key: keyOf(sentence),
        text: sentence,
        from: positions[start],
        to: positions[end - 1] + 1,
        until: positions[until - 1] >= 0 ? positions[until - 1] + 1 : positions[end - 1] + 1,
        ended,
      }
    })
    pieces.set(paragraph, found)
  }
  return found
}

/** Every sentence that can be checked. Headings, scraps and very long text are left alone. */
export function findSentences(state: EditorState, maxLength: number): Sentence[] {
  const cursor = state.selection.head
  const found: Sentence[] = []
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return
    const start = pos + 1
    for (const { key, text, from, to, until, ended } of piecesOf(node)) {
      if (text.length > maxLength) continue
      const left = cursor < start + from || cursor > start + until
      found.push({ key, text, from: start + from, to: start + to, left, complete: ended && cursor === start + to })
    }
  })
  return found
}
/** Every check in the note. One check can span several text nodes, for example around bold words. */
export function findChecks(doc: PMNode): PlacedCheck[] {
  const found = new Map<string, PlacedCheck>()
  doc.descendants((node, pos) => {
    const mark = node.isText && node.marks.find((m) => m.type.name === 'factCheck')
    if (!mark) return
    const check = mark.attrs.check as Check
    const placed = found.get(check.id)
    if (placed) placed.to = pos + node.nodeSize
    else found.set(check.id, { check, mark, from: pos, to: pos + node.nodeSize })
  })
  return [...found.values()]
}

/** Swap only the wrong words, and say which were swapped. Works backwards so earlier positions stay valid. */
export function replaceWords(tr: Transaction, start: number, end: number, fixes: Fix[]): Fix[] {
  const { text, positions } = readRange(tr.doc, start, end)
  const done: Fix[] = []
  const edits = fixes
    .map((fix) => ({ ...fix, at: text.indexOf(fix.wrong) }))
    .filter((fix) => fix.at >= 0 && !fix.wrong.includes('\n'))
    .sort((a, b) => b.at - a.at)
  let limit = text.length
  for (const { at, wrong, right } of edits) {
    if (at + wrong.length > limit) continue // overlaps a fix already made
    const from = positions[at]
    const to = positions[at + wrong.length - 1] + 1
    if (right) tr.insertText(right, from, to)
    else tr.delete(from, to)
    limit = at
    done.unshift({ wrong, right })
  }
  return done
}

export const FactCheck = Mark.create({
  name: 'factCheck',
  inclusive: false, // typing next to checked text isn't part of the check
  addAttributes() {
    return { check: { default: null, rendered: false } }
  },
  // No parseHTML on purpose: pasted copies start unchecked.
  renderHTML({ mark }) {
    const { id, verdict } = mark.attrs.check as Check
    return ['span', { 'data-check-id': id, class: `checked checked-${verdict}` }, 0]
  },
})

/** Crosses out just the words a fix would replace, not the whole sentence that was checked. */
function wrongWords(doc: PMNode, { check, from, to }: PlacedCheck): Decoration[] {
  if (check.verdict !== 'wrong') return []
  const { text, positions } = readRange(doc, from, to)
  return check.fixes.flatMap(({ wrong }) => {
    const at = text.indexOf(wrong)
    if (at < 0 || !wrong || wrong.includes('\n')) return []
    return [Decoration.inline(positions[at], positions[at + wrong.length - 1] + 1, { class: 'crossed-out' })]
  })
}

/** A range we follow through edits while Claude is working on it. */
export interface TrackedRange {
  id: string
  kind: 'checking' | 'source'
  from: number
  to: number
}

type TrackerMeta = { add: TrackedRange[] } | { remove: string[] }
const tracker = new PluginKey<TrackedRange[]>('trackedRanges')

export const trackedRanges = (state: EditorState) => tracker.getState(state) ?? []
export const track = (tr: Transaction, ...add: TrackedRange[]) =>
  tr.setMeta(tracker, { add } satisfies TrackerMeta).setMeta('addToHistory', false)
export const untrack = (tr: Transaction, ...remove: string[]) =>
  tr.setMeta(tracker, { remove } satisfies TrackerMeta).setMeta('addToHistory', false)
export const CheckTracking = Extension.create<{ onCheck: () => void }>({
  name: 'checkTracking',
  priority: 1000, // ahead of the hard break extension, which also uses Ctrl+Enter

  addOptions() {
    return { onCheck: () => {} }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => {
        this.options.onCheck()
        return true
      },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<TrackedRange[]>({
        key: tracker,
        state: {
          init: () => [],
          apply(tr, ranges) {
            let next = tr.docChanged
              ? ranges.map((r) => ({ ...r, from: tr.mapping.map(r.from, 1), to: tr.mapping.map(r.to, -1) }))
              : ranges
            const meta = tr.getMeta(tracker) as TrackerMeta | undefined
            if (meta && 'add' in meta) next = [...next, ...meta.add]
            if (meta && 'remove' in meta) next = next.filter((r) => !meta.remove.includes(r.id))
            return next
          },
        },
        // A colour only counts for the exact text that was checked.
        appendTransaction(transactions, _old, state) {
          if (!transactions.some((t) => t.docChanged)) return null
          const tr = state.tr
          for (const { check, mark, from, to } of findChecks(state.doc)) {
            if (readRange(state.doc, from, to).text !== check.checkedText) tr.removeMark(from, to, mark)
          }
          return tr.docChanged ? tr : null
        },
        props: {
          decorations(state) {
            return DecorationSet.create(state.doc, [
              ...trackedRanges(state)
                // Underlining the whole note would say nothing, so only mark partial sources.
                .filter((r) => r.from < r.to && !(r.kind === 'source' && r.from === 0))
                .map((r) => Decoration.inline(r.from, r.to, { class: r.kind })),
              ...findChecks(state.doc).flatMap((placed) => wrongWords(state.doc, placed)),
            ])
          },
        },
      }),
    ]
  },
})
