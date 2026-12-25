import { Placeholder } from '@tiptap/extensions'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type MouseEvent, type ReactNode, type Ref } from 'react'
import { checkText, writeText, type WritingAction } from './api'
import { CheckCard } from './CheckCard'
import {
  CheckTracking,
  FactCheck,
  findChecks,
  nextParagraph,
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
} from './checks'
import { DraftPanel, type Draft } from './DraftPanel'
import { FormatButtons, SelectionMenu, WRITING } from './formatting'
import { fetchNote, saveNote, titleOf, type Note, type NoteMeta } from './library'
import { createNoteSaver, type Move, type SaveState } from './noteSaver'
import { blocksToText, textToBlocks, toMarkdown } from './noteText'
import type { Settings } from './settings'
import { Icon, Menu } from './ui'

const MAX_CHECK = 2000
const MAX_WRITE = 60000
const AUTO_GAP = 4000 // between requests, to stay inside free per-minute limits
const FADE_AFTER = 2600 // matches the fade in styles.css

export type EditorAction = 'check' | 'review' | 'markdown' | 'pdf' | 'copy' | WritingAction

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

export function NoteEditor(props: Props) {
  const { ref, note, meta, settings, leading, trailing, onSettings, onSaved, onMoved, say } = props
  const [announcement, setAnnouncement] = useState('')
  const [card, setCard] = useState<OpenCard | null>(null)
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
  const auto = useRef({ running: false, timer: 0, lastEdit: 0, done: new Set<string>() })
  const callbacks = useRef({ onSaved, onMoved })
  callbacks.current = { onSaved, onMoved }
  const [saver] = useState(() =>
    createNoteSaver({
      note,
      store: { save: saveNote, load: fetchNote },
      read: () => ({ doc: editorRef.current!.getJSON(), text: plainText(editorRef.current!) }),
      onSaved: (meta) => callbacks.current.onSaved(meta),
      onMoved: (move) => callbacks.current.onMoved(move),
      onState: (state, error) => {
        setSaveState(state)
        if (error) say(`This note isn't saved. ${messageOf(error)}`, true)
      },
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

  /** Put a finished check into the note. Auto-correct also fixes spelling and grammar here; facts wait for a click. */
  const placeResult = useCallback(
    (editor: Editor, range: { from: number; to: number }, result: CheckResult, isAuto: boolean) => {
      const tr = closeHistory(editor.state.tr) // its own undo step
      const language = isAuto ? result.fixes.filter((f) => f.kind === 'language') : []
      const fixed = replaceWords(tr, range.from, range.to, language)
      const end = tr.mapping.map(range.to)
      const checkedText = readRange(tr.doc, range.from, end).text
      const type = editor.schema.marks.factCheck
      tr.removeMark(range.from, end, type)

      // Opinions and plans have nothing to confirm, so auto-correct leaves them unmarked.
      const nothingToCheck = isAuto && result.verdict === 'unsure' && result.checkable === false
      const verdict = nothingToCheck && fixed.length ? 'correct' : result.verdict
      const changed = fixed.length ? `Changed ${describeFixes(fixed)}. ` : ''
      const check: Check = {
        ...result,
        id: crypto.randomUUID(),
        verdict,
        explanation: changed + result.explanation,
        fixes: result.fixes.filter((f) => !language.includes(f) && checkedText.includes(f.wrong)),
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
      if (isAuto) auto.current.done.add(checkedText)
      if (tr.docChanged) editor.view.dispatch(tr)
      if (marked) drawHighlight(editor, check.id)
      setAnnouncement(`${VERDICTS[verdict].label}. ${check.explanation}`)
      if (fixed.length) say(`${changed}Press Ctrl+Z to undo.`)
      else if (!isAuto && verdict === 'correct') say(`Correct. ${check.explanation}`)
    },
    [say],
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
      const result = await checkText(text, context, false)
      if (editor.isDestroyed) return
      const range = trackedRanges(editor.state).find((r) => r.id === id)
      editor.view.dispatch(untrack(editor.state.tr, id))
      const unchanged = range && range.from < range.to && readRange(editor.state.doc, range.from, range.to).text === text
      if (!unchanged) return say('The text changed while it was being checked. Select it and check again.')
      placeResult(editor, range, result, false)
    } catch (error) {
      if (editor.isDestroyed) return
      editor.view.dispatch(untrack(editor.state.tr, id))
      say(messageOf(error), true)
    }
  }, [placeResult, say])

  /** Checks waiting paragraphs one at a time. */
  const runAuto = useCallback(async () => {
    const editor = editorRef.current
    const state = auto.current
    const isOn = () => latest.current.mode === 'auto'
    if (!editor || !isOn() || state.running) return
    state.running = true
    try {
      while (isOn() && !editor.isDestroyed) {
        const stillTyping = Date.now() - state.lastEdit < latest.current.delay * 1000
        const next = nextParagraph(editor.state, state.done, MAX_CHECK, stillTyping)
        if (!next) break
        const { text, from, to } = next
        state.done.add(text) // never sent twice, so an undone correction stays undone
        const id = crypto.randomUUID()
        const context = readRange(editor.state.doc, 0, to).text.slice(-4000)
        editor.view.dispatch(track(editor.state.tr, { id, kind: 'checking', from, to }))
        try {
          const result = await checkText(text, context, true)
          if (editor.isDestroyed) return
          const range = trackedRanges(editor.state).find((r) => r.id === id)
          editor.view.dispatch(untrack(editor.state.tr, id))
          if (!isOn()) return
          // If it was edited meanwhile, it comes round again as a new paragraph.
          if (range && range.from < range.to && readRange(editor.state.doc, range.from, range.to).text === text) {
            placeResult(editor, range, result, true)
          }
        } catch (error) {
          if (editor.isDestroyed) return
          editor.view.dispatch(untrack(editor.state.tr, id))
          if (isOn()) say(messageOf(error), true)
          return // wait for the next edit rather than repeat a failing request
        }
        await new Promise((resolve) => setTimeout(resolve, AUTO_GAP))
      }
    } finally {
      state.running = false
    }
  }, [placeResult, say])

  const changeMode = (mode: Settings['mode']) => {
    onSettings({ mode })
    latest.current = { ...latest.current, mode }
    if (mode === 'auto') {
      auto.current.done.clear() // turning it on covers what's already written
      void runAuto()
    }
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
      Placeholder.configure({ placeholder: 'Start writing. Select text to check it or change it with AI.' }),
      FactCheck,
      CheckTracking.configure({ onCheck: runCheck }),
    ],
    content: note.doc,
    autofocus: note.text.trim() ? false : 'end',
    editorProps: { attributes: { 'aria-label': 'Note', class: 'note' } },
    onCreate: ({ editor }) => {
      // Opening a note shouldn't send all of it to the AI, only what's edited from now on.
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'paragraph') auto.current.done.add(readRange(node, 0, node.content.size).text.trim())
      })
      fadeCorrect(editor)
    },
    onUpdate: ({ editor }) => {
      saver.changed()
      auto.current.lastEdit = Date.now()
      clearTimeout(auto.current.timer)
      auto.current.timer = window.setTimeout(runAuto, latest.current.delay * 1000 + 50)
      fadeCorrect(editor)
      setTyping(true)
      clearTimeout(typingTimer.current)
      typingTimer.current = window.setTimeout(() => setTyping(false), 1500)
    },
  })
  editorRef.current = editor

  useEffect(
    () => () => {
      clearTimeout(auto.current.timer)
      clearTimeout(typingTimer.current)
      clearTimeout(hoverTimer.current)
      request.current?.abort()
      saver.close()
    },
    [saver],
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

  // --- Hover card ---

  const openCheck = card && toReview.find((c) => c.id === card.id)

  const closeCard = useCallback(() => {
    clearTimeout(hoverTimer.current)
    setCard(null)
  }, [])

  useEffect(() => {
    if (!card) return
    addEventListener('scroll', closeCard, { passive: true })
    return () => removeEventListener('scroll', closeCard)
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
    if ((event.target as Element).closest('.card')) return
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
    setCard(next)
  }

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
    // Opened after the scroll event, which closes cards.
    setTimeout(() => setCard({ id: next.check.id, anchor: element.getClientRects()[0], takeFocus: true }), 80)
  }

  const acceptFix = () => {
    const placed = card && findChecks(editor.state.doc).find((p) => p.check.id === card.id)
    closeCard()
    if (!placed) return
    const tr = closeHistory(editor.state.tr)
    const fixed = replaceWords(tr, placed.from, placed.to, placed.check.fixes)
    if (fixed.length) {
      const end = tr.mapping.map(placed.to)
      const check: Check = {
        ...placed.check,
        id: crypto.randomUUID(),
        verdict: 'correct',
        correction: null,
        fixes: [],
        checkedText: readRange(tr.doc, placed.from, end).text,
      }
      tr.removeMark(placed.from, end, placed.mark.type).addMark(placed.from, end, placed.mark.type.create({ check }))
      const $from = tr.doc.resolve(placed.from)
      auto.current.done.add(readRange(tr.doc, $from.start(), $from.end()).text.trim())
      editor.view.dispatch(tr)
      drawHighlight(editor, check.id)
    }
    editor.commands.focus()
  }

  const ignoreCheck = () => {
    const placed = card && findChecks(editor.state.doc).find((p) => p.check.id === card.id)
    closeCard()
    if (placed) {
      const $from = editor.state.doc.resolve(placed.from)
      auto.current.done.add(readRange(editor.state.doc, $from.start(), $from.end()).text.trim())
      editor.view.dispatch(editor.state.tr.removeMark(placed.from, placed.to, placed.mark).setMeta('addToHistory', false))
    }
    editor.commands.focus()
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
        {toReview.length > 0 && (
          <button type="button" className="to-review" title="Go to the next one (Ctrl+.)" onClick={review}>
            {toReview.length} to review
          </button>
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
          <Menu label="Export" trigger={<Icon name="more" />} className="icon-button">
            {(close) => (
              <>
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

      <div className={draft ? 'work work-with-draft' : 'work'}>
        <main className="sheet" data-tour="note">
          {settings.tools === 'bar' && (
            <div className="format-bar">
              <FormatButtons editor={editor} />
            </div>
          )}
          <EditorContent editor={editor} className="note-holder" />
          <SelectionMenu
            editor={editor}
            showFormats={settings.tools === 'popup'}
            onCheck={runCheck}
            onWrite={(action) => startDraft(action)}
          />
        </main>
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

      {card && openCheck && (
        <CheckCard
          check={openCheck}
          anchor={card.anchor}
          takeFocus={card.takeFocus}
          onReplace={acceptFix}
          onIgnore={ignoreCheck}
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
    { value: 'auto', name: 'Auto-correct', hint: 'Fix spelling and check facts whenever you pause typing' },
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
