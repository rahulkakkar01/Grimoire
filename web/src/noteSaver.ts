import type { JSONContent } from '@tiptap/core'
import type { Note, NoteMeta } from './library'

const WAIT = 500 // after the last change
const RETRY = 5000
/** Browsers drop bigger requests if the page closes while they are being sent (the limit is 64 KB). */
const SAFE_SIZE = 60_000

export interface NoteContent {
  doc: JSONContent
  text: string
  checked?: string[]
}

/** Where notes are kept: the server, or a stand-in for tests. Errors carry the HTTP status. */
export interface NoteStore {
  save: (id: string, content: NoteContent & { rev: number }, keepalive: boolean) => Promise<NoteMeta>
  load: (id: string) => Promise<Note>
}

export type SaveState = 'saving' | 'saved' | 'failed'

export interface Move {
  from: string
  to: NoteMeta
  reason: 'changed elsewhere' | 'deleted elsewhere'
}

interface Options {
  note: Pick<NoteMeta, 'id' | 'rev'>
  store: NoteStore
  read: () => NoteContent
  onSaved: (meta: NoteMeta) => void
  /** The original couldn't be written to, so this text now lives in a new note, and later changes go there too. */
  onMoved: (move: Move) => void
  /** The error comes only with the first failure in a row. */
  onState: (state: SaveState, error?: unknown) => void
  page?: EventTarget
}

export type NoteSaver = ReturnType<typeof createNoteSaver>

/** Keeps one open note saved. It never overwrites someone else's version, and never gives up on unsaved text. */
export function createNoteSaver({ note, store, read, onSaved, onMoved, onState, page = window }: Options) {
  let { id, rev } = note
  let unsaved = false
  let failed = false
  let survivesClosing = true
  let running: Promise<boolean> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let moved: Omit<Move, 'to'> | null = null
  let closed = false
  /** Versions sent without hearing back. They may have been saved all the same. */
  const unanswered = new Set<string>()

  const moveToNewNote = (reason: Move['reason']) => {
    moved = { from: moved?.from ?? id, reason }
    id = crypto.randomUUID()
    rev = 0
    unanswered.clear()
  }

  const send = async () => {
    const content = read()
    const body = JSON.stringify(content.doc)
    survivesClosing = new TextEncoder().encode(body + JSON.stringify([content.text, content.checked])).length < SAFE_SIZE
    unsaved = false
    try {
      const meta = await store.save(id, { ...content, rev }, survivesClosing)
      rev = meta.rev
      unanswered.clear()
      onSaved(meta)
      if (moved) onMoved({ ...moved, to: meta })
      moved = null
    } catch (error) {
      unsaved = true
      const status = (error as { status?: number }).status
      if (status === 409) {
        const current = await store.load(id)
        // Our own save may have arrived although its answer got lost.
        if (unanswered.has(JSON.stringify(current.doc))) rev = current.rev
        else moveToNewNote('changed elsewhere')
      } else if (status === 404 && rev > 0) {
        moveToNewNote('deleted elsewhere')
      } else {
        unanswered.add(body)
        throw error
      }
    }
  }

  const sendAll = async () => {
    try {
      while (unsaved) await send()
      failed = false
      onState('saved')
      return true
    } catch (error) {
      onState('failed', failed ? undefined : error)
      failed = true
      timer = setTimeout(flush, RETRY)
      return false
    }
  }

  const flush = (): Promise<boolean> => {
    if (running) return running // it goes round again for newer changes
    clearTimeout(timer)
    if (!unsaved) return Promise.resolve(true)
    running = sendAll().finally(() => {
      running = null
      if (closed && !unsaved) stopListening()
    })
    return running
  }

  const onLeavePage = (event: Event) => {
    void flush()
    // Only ask the person to wait if something could really be lost.
    if (event.type === 'beforeunload' && (failed || unsaved || (running && !survivesClosing))) event.preventDefault()
  }
  const stopListening = () => {
    page.removeEventListener('beforeunload', onLeavePage)
    page.removeEventListener('pagehide', onLeavePage)
  }
  page.addEventListener('beforeunload', onLeavePage)
  page.addEventListener('pagehide', onLeavePage)

  return {
    /** The note was edited. */
    changed() {
      unsaved = true
      if (failed) return // already being retried
      onState('saving')
      clearTimeout(timer)
      timer = setTimeout(flush, WAIT)
    },
    /** Save now. False if it couldn't be saved. */
    flush,
    /** The editor is going away. Anything still unsaved is kept here until it's saved. */
    close() {
      closed = true
      if (!unsaved && !running) return stopListening()
      const last = read()
      read = () => last
      void flush()
    },
  }
}
