import { Placeholder } from '@tiptap/extensions'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type Ref } from 'react'
import { ApiError, checkSentences, checkText, writeHeading, writeText, type WritingAction } from './api'
import { createAutoCheck, type AutoCheck, type AutoCheckStatus, type Sentence } from './autoCheck'
import { createAutoHeading } from './autoHeading'
import { CheckCard } from './CheckCard'
import {
  CheckTracking,
  FactCheck,
  findChecks,
  findSentences,
  readRange,
  replaceWords,
  track,
  trackedRanges,
  trimRange,
  untrack,
  VERDICTS,
  type Check,
  type CheckResult,
  type Fix,
  type Reference,
} from './checks'
import { readingLabel, type Book } from './books'
import { DraftPanel, type Draft } from './DraftPanel'
import { FormatButtons, SelectionMenu, WRITING } from './formatting'
import { fetchNote, saveNote, titleOf, type Note, type NoteMeta } from './library'
import { MarginNotes, type Decision } from './MarginNotes'
import { createNoteSaver, type Move, type SaveState } from './noteSaver'
import { blocksToText, textToBlocks, toMarkdown } from './noteText'
import { PassagePanel } from './PassagePanel'
import type { Settings } from './settings'
import { Icon, Menu } from './ui'

const MAX_CHECK = 2000
const MAX_WRITE = 60000
const MAX_HEADING = 6000 // the start of a long note says enough
const MARGIN_FITS = 860 // pixels
const FADE_AFTER = 2600 // matches the fade in styles.css

export type EditorAction = 'check' | 'check-rest' | 'recheck' | 'review' | 'markdown' | 'pdf' | 'copy' | WritingAction

export interface EditorHandle {
  /** Save now. False if it couldn't be saved. */
  flush: () => Promise<boolean>
  run: (action: EditorAction) => void
}

interface Props {
  ref: Ref<EditorHandle>
  note: Note
  meta: NoteMeta
  settings: Settings
  books: Book[]
  onBook: (id: string | null) => void
  leading: ReactNode
  trailing: ReactNode
  onSettings: (change: Partial<Settings>) => void
  onSaved: (meta: NoteMeta) => void
  /** This text now lives in another note, because the original was changed or deleted elsewhere. */
  onMoved: (move: Move) => void
  say: (text: string, isError?: boolean) => void
}

interface OpenCard {
  id: string
  anchor: DOMRect
  takeFocus: boolean
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Try again.')

const describeFixes = (fixes: Fix[]) =>
  fixes.map(({ wrong, right }) => (right ? `“${wrong}” to “${right}”` : `“${wrong}” (removed)`)).join(', ')

const plainText = (editor: Editor) => editor.getText({ blockSeparator: '\n' })

/** New notes start with an empty heading line, for you or the AI to fill. */
const hasEmptyHeading = ({ state: { doc } }: Editor) => doc.firstChild?.type.name === 'heading' && !doc.firstChild.content.size

export function NoteEditor(props: Props) {
  const { ref, note, meta, settings, books, onBook, leading, trailing, onSettings, onSaved, onMoved, say } = props
  const [announcement, setAnnouncement] = useState('')
  const [card, setCard] = useState<OpenCard | null>(null)
  const [decision, setDecision] = useState<Decision | null>(null)
  const work = useRef<HTMLDivElement>(null)
  const [isWide, setIsWide] = useState(false)
  const [passage, setPassage] = useState<Reference | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [typing, setTyping] = useState(false)
  const typingTimer = useRef(0)
  const request = useRef<AbortController | null>(null)
  const hoverTimer = useRef(0)
  const fading = useRef(new Set<string>())
  const editorRef = useRef<Editor | null>(null)
  const latest = useRef(settings)
  latest.current = settings
  const book = useRef(meta.book)
  book.current = meta.book
  const auto = useRef<AutoCheck | null>(null)
  const [autoStatus, setAutoStatus] = useState<AutoCheckStatus>({ unchecked: 0, asked: 0 })
  const isNamed = useRef(false)
  isNamed.current = meta.name !== null
  const callbacks = useRef({ onSaved, onMoved })
  callbacks.current = { onSaved, onMoved }
  const [saver] = useState(() =>
    createNoteSaver({
      note,
      store: { save: saveNote, load: fetchNote },
      read: () => ({
        doc: editorRef.current!.getJSON(),
        text: plainText(editorRef.current!),
        checked: auto.current?.checkedKeys(),
      }),
      onSaved: (meta) => callbacks.current.onSaved(meta),
      onMoved: (move) => callbacks.current.onMoved(move),
      onState: (state, error) => {
        setSaveState(state)
        if (error) say(`This note isn't saved. ${messageOf(error)}`, true)
      },
    }),
  )

  const [heading] = useState(() =>
    createAutoHeading({
      read: () => {
        const editor = editorRef.current
        if (!editor || editor.isDestroyed || isNamed.current || !hasEmptyHeading(editor)) return null
        const isTypingIt = editor.state.selection.$head.index(0) === 0
        return isTypingIt ? null : plainText(editor).trim()
      },
      write: (text) => writeHeading(text.slice(0, MAX_HEADING)),
      place: (text) => {
        const editor = editorRef.current!
        if (editor.isDestroyed || !hasEmptyHeading(editor)) return
        editor.view.dispatch(closeHistory(editor.state.tr).insertText(text, 1)) // its own undo step
        setAnnouncement(`Heading added: ${text}`)
      },
      onError: (error) => say(`No heading was added. ${messageOf(error)}`),
    }),
  )

  // --- Checking ---

  /** Correct text only needs a moment of green. */
  const fadeCorrect = useCallback((editor: Editor) => {
    for (const { check } of findChecks(editor.state.doc)) {
      if (check.verdict !== 'correct' || fading.current.has(check.id)) continue
      fading.current.add(check.id)
      setTimeout(() => {
        fading.current.delete(check.id)
        if (editor.isDestroyed) return
        const placed = findChecks(editor.state.doc).find((p) => p.check.id === check.id)
        if (!placed) return
        editor.view.dispatch(editor.state.tr.removeMark(placed.from, placed.to, placed.mark).setMeta('addToHistory', false))
      }, FADE_AFTER)
    }
  }, [])

  /** Sentences touched by a range don't need checking again. */
  const markSentences = useCallback((editor: Editor, from: number, to: number, whole = false) => {
    const inside = (s: Sentence) => (whole ? s.from >= from && s.to <= to : s.from < to && s.to > from)
    auto.current?.markChecked(findSentences(editor.state, MAX_CHECK).filter(inside).map((s) => s.key))
  }, [])

  /**
   * Put a finished check into the note. With `proofread`, spelling and grammar are fixed here; facts wait for a click.
   * Gives back what was changed.
   */
  const placeResult = useCallback(
    (editor: Editor, range: { from: number; to: number }, result: CheckResult, { isAuto, proofread }: { isAuto: boolean; proofread: boolean }) => {
      const tr = closeHistory(editor.state.tr) // its own undo step
      const language = proofread ? result.fixes.filter((f) => f.kind === 'language') : []
      const fixed = replaceWords(tr, range.from, range.to, language)
      const end = tr.mapping.map(range.to)
      const checkedText = readRange(tr.doc, range.from, end).text
      const type = editor.schema.marks.factCheck
      tr.removeMark(range.from, end, type)

      // A spelling fix can change the words a fact fix points at. Then only the full correction is safe.
      const facts = result.fixes.filter((f) => f.kind !== 'language')
      let fixes = facts.filter((f) => checkedText.split(f.wrong).length === 2)
      if (fixes.length < facts.length) {
        const { correction } = result
        fixes = correction && !checkedText.includes('\n') ? [{ wrong: checkedText, right: correction }] : []
      }

      // Opinions and plans have nothing to confirm, so automatic checks leave them unmarked.
      const nothingToCheck = isAuto && result.verdict === 'unsure' && result.checkable === false
      const verdict = nothingToCheck && fixed.length ? 'correct' : result.verdict
      const changed = fixed.length ? `Changed ${describeFixes(fixed)}. ` : ''
      const check: Check = {
        ...result,
        id: crypto.randomUUID(),
        verdict,
        explanation: changed + result.explanation,
        fixes,
        checkedText,
      }
      const marked = !nothingToCheck || fixed.length > 0
      if (marked) tr.addMark(range.from, end, type.create({ check }))
      if (!fixed.length) tr.setMeta('addToHistory', false)
      if (!isAuto) {
        // Drop the selection if it's still on this text, or it would hide the new colour.
        const { from, to } = editor.state.selection
        if (from < end && to > range.from) tr.setSelection(TextSelection.create(tr.doc, end))
      }
      if (tr.docChanged) editor.view.dispatch(tr)
      markSentences(editor, range.from, end, true)
      if (marked) drawHighlight(editor, check.id)
      setAnnouncement(`${VERDICTS[verdict].label}. ${check.explanation}`)
      return fixed
    },
    [markSentences],
  )
  const runCheck = useCallback(async () => {
    const editor = editorRef.current
    if (!editor) return
    const { doc, selection } = editor.state
    const selected = trimRange(doc, selection.from, selection.to)
    if (!selected) return say('Select some text first, then press Ctrl+Enter to check it.')
    const { text, from, to } = selected
    if (text.length > MAX_CHECK) return say(`Select less text. A check can cover up to ${MAX_CHECK} characters.`)
    const busy = trackedRanges(editor.state).some((r) => r.kind === 'checking' && r.from < to && r.to > from)
    if (busy) return say('This text is already being checked.')

    const context = readRange(doc, doc.resolve(from).start(), doc.resolve(to).end()).text.slice(0, 20000)
    const id = crypto.randomUUID()
    setAnnouncement('Checking')
    editor.view.dispatch(track(editor.state.tr, { id, kind: 'checking', from, to }))
    try {
      const result = await checkText(text, context, book.current)
      if (editor.isDestroyed) return
      const range = trackedRanges(editor.state).find((r) => r.id === id)
      editor.view.dispatch(untrack(editor.state.tr, id))
      const unchanged = range && range.from < range.to && readRange(editor.state.doc, range.from, range.to).text === text
      if (!unchanged) return say('The text changed while it was being checked. Select it and check again.')
      placeResult(editor, range, result, { isAuto: false, proofread: false })
      if (result.verdict === 'correct') say(`Correct. ${result.explanation}`)
    } catch (error) {
      if (editor.isDestroyed) return
      editor.view.dispatch(untrack(editor.state.tr, id))
      say(messageOf(error), (error as ApiError).status !== 409)
    }
  }, [placeResult, say])

  /** Checks a few sentences with one request. */
  const checkBatch = useCallback(
    async (batch: Sentence[]) => {
      const editor = editorRef.current!
      const { doc } = editor.state
      const ranges = batch.map(({ from, to }) => ({ id: crypto.randomUUID(), kind: 'checking' as const, from, to }))
      const ids = ranges.map((r) => r.id)
      const before = readRange(doc, 0, batch[0].from).text.length
      const context = readRange(doc, 0, batch.at(-1)!.to).text.slice(Math.max(0, before - 1000)).slice(0, 20000)
      const isAuto = () => latest.current.mode === 'auto'
      editor.view.dispatch(track(editor.state.tr, ...ranges))
      try {
        const results = await checkSentences(batch.map((s) => s.text), context, isAuto(), book.current)
        const changes: Fix[] = []
        const done = batch.map((sentence, i) => {
          const result = results[i]
          if (!result || editor.isDestroyed) return false
          // Switched off meanwhile: only finish what was asked for by hand.
          if (!isAuto() && !auto.current?.isAsked(sentence.key)) return false
          const range = trackedRanges(editor.state).find((r) => r.id === ids[i])
          // If it was edited meanwhile, it comes round again as a new sentence.
          if (!range || range.from >= range.to || readRange(editor.state.doc, range.from, range.to).text !== sentence.text) return false
          changes.push(...placeResult(editor, range, result, { isAuto: true, proofread: isAuto() }))
          return true
        })
        if (changes.length) say(`Changed ${describeFixes(changes)}. Press Ctrl+Z to undo.`)
        return done
      } finally {
        if (!editor.isDestroyed) editor.view.dispatch(untrack(editor.state.tr, ...ids))
      }
    },
    [placeResult, say],
  )

  const changeMode = (mode: Settings['mode']) => {
    onSettings({ mode })
    latest.current = { ...latest.current, mode }
    auto.current?.switched()
  }

  const checkRest = () => {
    if (!auto.current?.checkRest()) say('Every sentence in this note has been checked.')
  }
  const recheck = () => {
    if (!auto.current?.recheckAll()) say('There are no full sentences to check yet.')
  }
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2] },
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        link: false,
        strike: false,
        underline: false,
      }),
      Placeholder.configure({
        showOnlyCurrent: false, // styles.css picks the lines that show it
        placeholder: ({ node, pos }) =>
          node.type.name === 'heading' ? 'Heading'
          : pos > 0 ? 'Start writing. The AI adds a heading from your text, and you can change it.'
          : 'Start writing. Select text to check it or change it with AI.',
      }),
      FactCheck,
      CheckTracking.configure({ onCheck: runCheck }),
    ],
    content: note.doc,
    autofocus: note.text.trim() ? false : 'end',
    editorProps: { attributes: { 'aria-label': 'Note', class: 'note' } },
    onCreate: ({ editor }) => {
      auto.current = createAutoCheck({
        checked: note.checked ?? [],
        sentences: () => findSentences((editorRef.current ?? editor).state, MAX_CHECK),
        check: checkBatch,
        isOn: () => latest.current.mode === 'auto',
        delay: () => latest.current.delay * 1000,
        onChecked: () => saver.changed(),
        onStatus: setAutoStatus,
        onError: (error) => say((error as ApiError).status === 409 ? messageOf(error) : `${messageOf(error)} Checking will carry on by itself.`, (error as ApiError).status !== 409),
      })
      if (!note.checked) for (const { from, to } of findChecks(editor.state.doc)) markSentences(editor, from, to, true)
      fadeCorrect(editor)
      heading.edited()
    },
    onUpdate: ({ editor, transaction }) => {
      // Undo would take back this newer edit instead.
      if (transaction.getMeta('addToHistory') !== false) setDecision(null)
      saver.changed()
      auto.current?.edited()
      heading.edited()
      fadeCorrect(editor)
      setTyping(true)
      clearTimeout(typingTimer.current)
      typingTimer.current = window.setTimeout(() => setTyping(false), 1500)
    },
    onSelectionUpdate: () => {
      auto.current?.moved()
      heading.edited()
    },
  })
  editorRef.current = editor

  useEffect(
    () => () => {
      auto.current?.close()
      heading.close()
      clearTimeout(typingTimer.current)
      clearTimeout(hoverTimer.current)
      request.current?.abort()
      saver.close()
    },
    [saver, heading],
  )

  const { toReview, words } = useEditorState({
    editor,
    selector: ({ editor }) => ({
      toReview: findChecks(editor.state.doc)
        .map((p) => p.check)
        .filter((c) => c.verdict !== 'correct'),
      words: plainText(editor).split(/\s+/).filter(Boolean).length,
    }),
  })

  // --- Margin ---

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setIsWide(entry.contentRect.width >= MARGIN_FITS))
    observer.observe(work.current!)
    return () => observer.disconnect()
  }, [])
  /** With room beside the text, checks are explained there. Otherwise they open in a card. */
  const hasMargin = isWide && !draft && !passage

  // --- Hover card ---

  const openCheck = card && toReview.find((c) => c.id === card.id)

  const closeCard = useCallback(() => {
    clearTimeout(hoverTimer.current)
    setCard(null)
  }, [])

  useEffect(() => {
    if (!card) return
    const onScroll = (e: Event) => !(e.target as Element).closest?.('.card') && closeCard()
    addEventListener('scroll', onScroll, { passive: true, capture: true })
    return () => removeEventListener('scroll', onScroll, { capture: true })
  }, [card, closeCard])

  const cardAt = (event: MouseEvent, takeFocus: boolean): OpenCard | null => {
    const checked = (event.target as Element).closest<HTMLElement>('[data-check-id]')
    if (!checked) return null
    // Text can wrap, so anchor to the line under the pointer.
    const lines = [...checked.getClientRects()]
    const anchor = lines.find((r) => event.clientY >= r.top && event.clientY <= r.bottom) ?? lines[0]
    return { id: checked.dataset.checkId!, anchor, takeFocus }
  }

  const onPointerOver = (event: MouseEvent) => {
    clearTimeout(hoverTimer.current)
    if (hasMargin || (event.target as Element).closest('.card')) return
    const next = event.buttons ? null : cardAt(event, false)
    hoverTimer.current = window.setTimeout(
      () => setCard((open) => (next && open?.id === next.id ? open : next)),
      next ? 200 : 250,
    )
  }

  const onClick = (event: MouseEvent) => {
    const next = editor.state.selection.empty ? cardAt(event, false) : null
    if (!next) return
    clearTimeout(hoverTimer.current)
    if (hasMargin) focusMargin(next.id)
    else setCard(next)
  }
  const focusMargin = (id: string) =>
    work.current!.querySelector<HTMLElement>(`[data-margin-id="${id}"]`)?.focus({ preventScroll: true })

  /** Go to the next thing that needs a decision, starting from the cursor. */
  const review = () => {
    const waiting = findChecks(editor.state.doc).filter((p) => p.check.verdict !== 'correct')
    if (!waiting.length) return say('Nothing to review.')
    const cursor = editor.state.selection.head
    const inside = waiting.find((p) => p.from <= cursor && p.to >= cursor && card?.id !== p.check.id)
    const next = inside ?? waiting.find((p) => p.from > cursor) ?? waiting[0]
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, next.to)))
    const element = editor.view.dom.querySelector<HTMLElement>(`[data-check-id="${next.check.id}"]`)!
    element.scrollIntoView({ block: 'center' })
    if (hasMargin) return focusMargin(next.check.id)
    // Opened after the scroll event, which closes cards.
    setTimeout(() => setCard({ id: next.check.id, anchor: element.getClientRects()[0], takeFocus: true }), 80)
  }

  const acceptFix = (id: string) => {
    const placed = findChecks(editor.state.doc).find((p) => p.check.id === id)
    closeCard()
    if (!placed) return
    const { check, from, to } = placed
    let tr = closeHistory(editor.state.tr)
    let fixed = replaceWords(tr, from, to, check.fixes)
    let complete = fixed.length === check.fixes.length
    if (!complete && check.correction && !check.checkedText.includes('\n')) {
      // The fixes overlap, so swap the whole text rather than half of it.
      tr = closeHistory(editor.state.tr)
      fixed = replaceWords(tr, from, to, [{ wrong: check.checkedText, right: check.correction }])
      complete = fixed.length === 1
    }
    if (fixed.length) {
      const end = tr.mapping.map(to)
      const next: Check = {
        ...check,
        id: crypto.randomUUID(),
        verdict: complete ? 'correct' : 'unsure',
        explanation: complete ? check.explanation : 'Only part of this could be fixed. Select it and check again.',
        correction: null,
        fixes: [],
        checkedText: readRange(tr.doc, from, end).text,
      }
      tr.removeMark(from, end, placed.mark.type).addMark(from, end, placed.mark.type.create({ check: next }))
      editor.view.dispatch(tr)
      markSentences(editor, from, end)
      drawHighlight(editor, next.id)
      if (complete) setDecision({ at: from, text: 'Corrected', undo: () => editor.commands.undo() })
    }
    editor.commands.focus(null, { scrollIntoView: false })
  }

  const ignoreCheck = (id: string) => {
    const placed = findChecks(editor.state.doc).find((p) => p.check.id === id)
    closeCard()
    if (placed) {
      markSentences(editor, placed.from, placed.to)
      const { from, to, mark } = placed
      editor.view.dispatch(editor.state.tr.removeMark(from, to, mark).setMeta('addToHistory', false))
      const undo = () => {
        editor.view.dispatch(editor.state.tr.addMark(from, to, mark).setMeta('addToHistory', false))
        setDecision(null)
      }
      setDecision({ at: from, text: 'Kept as written', undo })
    }
    editor.commands.focus(null, { scrollIntoView: false })
  }

  const openReference = (reference: Reference) => {
    closeCard()
    discardDraft()
    setPassage(reference)
  }

  // --- Summarise, rewrite, expand and prettify ---

  const discardDraft = () => {
    request.current?.abort()
    if (draft) editor.view.dispatch(untrack(editor.state.tr, draft.id))
    setDraft(null)
  }

  const fetchDraft = async (base: Draft, options: Settings) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const pending = { ...base, text: null, error: null }
    setDraft(pending)
    try {
      const text = await writeText(base.action, base.source, options, controller.signal)
      if (!controller.signal.aborted) setDraft({ ...pending, text })
    } catch (error) {
      if (!controller.signal.aborted) setDraft({ ...pending, error: messageOf(error) })
    }
  }

  const startDraft = (action: WritingAction, wholeNote = false) => {
    const { doc, selection } = editor.state
    const { $from, $to } = selection
    const whole = wholeNote || selection.empty
    const inOneBlock = !whole && $from.sameParent($to) && $from.parent.isTextblock
    // Selecting everything puts the ends outside any block.
    const from = whole ? 0 : inOneBlock ? selection.from : $from.depth ? $from.before(1) : selection.from
    const to = whole ? doc.content.size : inOneBlock ? selection.to : $to.depth ? $to.after(1) : selection.to
    const source = inOneBlock ? readRange(doc, from, to).text.trim() : blocksToText(doc, from, to)
    if (!source) return say('Write something first.')
    if (source.length > MAX_WRITE) return say('This is too long to send at once. Select part of the note instead.')

    discardDraft()
    setPassage(null)
    const id = crypto.randomUUID()
    editor.view.dispatch(track(editor.state.tr, { id, kind: 'source', from, to }))
    void fetchDraft({ id, action, scope: whole ? 'note' : 'selection', source, text: null, error: null }, settings)
  }

  const useDraft = (how: 'insert' | 'replace') => {
    if (!draft?.text) return
    const { doc } = editor.state
    const range = trackedRanges(editor.state).find((r) => r.id === draft.id)
    const blocks = textToBlocks(draft.text)
    if (how === 'insert') {
      const $end = doc.resolve(range?.to ?? doc.content.size)
      editor.commands.insertContentAt($end.depth ? $end.after(1) : $end.pos, blocks)
    } else {
      if (!range || range.from >= range.to) return say('The original text is gone. Use Insert below instead.')
      const inline = doc.resolve(range.from).parent.isTextblock
      if (inline && blocks.length === 1 && blocks[0].type === 'paragraph') {
        if (blocks[0].content!.some((c) => c.marks)) {
          editor.commands.insertContentAt({ from: range.from, to: range.to }, blocks[0].content!)
        } else {
          editor.view.dispatch(editor.state.tr.insertText(draft.text.trim(), range.from, range.to))
        }
      } else {
        editor.commands.insertContentAt({ from: range.from, to: range.to }, blocks)
      }
    }
    discardDraft()
    editor.commands.focus()
  }

  // --- Export ---

  const downloadMarkdown = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([toMarkdown(editor.getJSON())], { type: 'text/markdown' }))
    const title = titleOf({ ...meta, text: plainText(editor) }) // the saved title can be a moment behind
    link.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80).replace(/[. ]+$/, '').trim() || 'Note'}.md`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  const copyFormatted = async () => {
    const box = new DOMParser().parseFromString(editor.getHTML(), 'text/html').body
    for (const span of box.querySelectorAll('[data-check-id]')) span.replaceWith(...span.childNodes)
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([box.innerHTML], { type: 'text/html' }),
          'text/plain': new Blob([plainText(editor)], { type: 'text/plain' }),
        }),
      ])
      say('Copied. Paste it into an email or document.')
    } catch {
      say("Your browser didn't allow copying. Click in the note, then try again.", true)
    }
  }

  const run = (action: EditorAction) => {
    if (action === 'check') void runCheck()
    else if (action === 'check-rest') checkRest()
    else if (action === 'recheck') recheck()
    else if (action === 'review') review()
    else if (action === 'markdown') downloadMarkdown()
    else if (action === 'pdf') print()
    else if (action === 'copy') void copyFormatted()
    else startDraft(action)
  }
  useImperativeHandle(ref, () => ({ flush: saver.flush, run }))

  const minutes = Math.max(1, Math.round(words / 220))

  return (
    <div className={typing ? 'page is-typing' : 'page'} onMouseOver={onPointerOver} onClick={onClick}>
      <header className="top">
        {leading}
        <select
          className="book-select"
          aria-label="Book this note is about"
          title="Checks use this book first"
          value={meta.book ?? ''}
          onChange={(e) => onBook(e.target.value || null)}
        >
          <option value="">No book</option>
          {books.map((b) => (
            <option key={b.id} value={b.id} disabled={!b.ready && b.id !== meta.book}>
              {b.title}
              {!b.ready && ` (${readingLabel(b)})`}
            </option>
          ))}
        </select>
        {toReview.length > 0 && (
          <button type="button" className="to-review" title="Go to the next one (Ctrl+.)" onClick={review}>
            {toReview.length} to review
          </button>
        )}
        {autoStatus.asked > 0 ? (
          <button type="button" className="button button-quiet" onClick={() => auto.current?.stop()}>
            Checking {autoStatus.asked} {autoStatus.asked === 1 ? 'sentence' : 'sentences'}. Stop
          </button>
        ) : (
          autoStatus.unchecked > 0 && (
            <button type="button" className="button button-quiet" title="Send them to the AI, once each" onClick={checkRest}>
              Check {autoStatus.unchecked} unchecked
            </button>
          )
        )}
        <div className="top-end">
          <ModeToggle mode={settings.mode} onChange={changeMode} />
          <Menu label="AI for the whole note" trigger={<><Icon name="spark" /> AI</>} className="button ai-button">
            {(close) =>
              WRITING.map(({ action, name }) => (
                <button key={action} type="button" onClick={() => (close(), startDraft(action, true))}>
                  {name} the note
                </button>
              ))
            }
          </Menu>
          <Menu label="Export and recheck" trigger={<Icon name="more" />} className="icon-button">
            {(close) => (
              <>
                <button type="button" onClick={() => (close(), recheck())}>
                  Recheck whole note
                </button>
                <button type="button" onClick={() => (close(), run('markdown'))}>
                  Download as Markdown
                </button>
                <button type="button" onClick={() => (close(), setTimeout(() => run('pdf')))}>
                  Print or save as PDF
                </button>
                <button type="button" onClick={() => (close(), run('copy'))}>
                  Copy with formatting
                </button>
              </>
            )}
          </Menu>
          {trailing}
        </div>
      </header>

      <div ref={work} className={draft || passage ? 'work work-with-draft' : 'work'}>
        <main className={hasMargin ? 'sheet with-margin' : 'sheet'} data-tour="note">
          {settings.tools === 'bar' && (
            <div className="format-bar">
              <FormatButtons editor={editor} />
            </div>
          )}
          <div className="sheet-body">
            <EditorContent editor={editor} className="note-holder" />
            {hasMargin && (
              <MarginNotes
                editor={editor}
                checks={toReview}
                decision={decision}
                onReference={openReference}
                onReplace={acceptFix}
                onIgnore={ignoreCheck}
              />
            )}
          </div>
        </main>
        {passage && !draft && <PassagePanel reference={passage} onClose={() => setPassage(null)} />}
        {draft && (
          <DraftPanel
            key={draft.id}
            draft={draft}
            depth={settings.depth}
            onRetry={(depth) => {
              onSettings({ depth })
              void fetchDraft(draft, { ...settings, depth })
            }}
            onInsert={() => useDraft('insert')}
            onReplace={() => useDraft('replace')}
            onDiscard={discardDraft}
          />
        )}
      </div>

      <footer className="status">
        <span>
          {words} {words === 1 ? 'word' : 'words'}
        </span>
        {words > 0 && <span>{minutes} min read</span>}
        <span className={`save-${saveState}`}>
          {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : 'Not saved, trying again'}
        </span>
      </footer>

      {/* Outside the blurred sheet, which would shift anything placed against the window. */}
      <SelectionMenu
        editor={editor}
        showFormats={settings.tools === 'popup'}
        onCheck={runCheck}
        onWrite={(action) => startDraft(action)}
      />
      {card && openCheck && !hasMargin && (
        <CheckCard
          check={openCheck}
          anchor={card.anchor}
          takeFocus={card.takeFocus}
          onReference={openReference}
          onReplace={() => acceptFix(card.id)}
          onIgnore={() => ignoreCheck(card.id)}
          onClose={() => {
            closeCard()
            editor.commands.focus()
          }}
        />
      )}
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
    </div>
  )
}

/** The highlighter stroke: drawn once, when a verdict lands. */
function drawHighlight(editor: Editor, id: string) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const el of editor.view.dom.querySelectorAll(`.checked[data-check-id="${id}"]`)) {
    el.animate([{ backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%' }], { duration: 450, easing: 'ease-out' })
  }
}

function ModeToggle({ mode, onChange }: { mode: Settings['mode']; onChange: (mode: Settings['mode']) => void }) {
  const options = [
    { value: 'selection', name: 'Selected text', hint: 'Only check text you select' },
    { value: 'auto', name: 'Auto-correct', hint: 'Fix spelling and check the facts of each sentence once, as you finish it' },
  ] as const
  return (
    <div className="mode" role="group" aria-label="What to check" data-tour="mode" onMouseDown={(e) => e.preventDefault()}>
      {options.map(({ value, name, hint }) => (
        <button key={value} type="button" title={hint} aria-pressed={mode === value} onClick={() => mode !== value && onChange(value)}>
          {name}
        </button>
      ))}
    </div>
  )
}
