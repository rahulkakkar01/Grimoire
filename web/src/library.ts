import type { JSONContent } from '@tiptap/core'
import { request } from './api'

export interface NoteMeta {
  id: string
  rev: number
  /** Set by renaming; otherwise the first line is the title. */
  name: string | null
  text: string
  folder: string | null
  /** Id of the book this note is about. */
  book: string | null
  tags: string[]
  pinned: boolean
  deleted: string | null
  created: string
  updated: string
  /** How many checks are waiting for a decision. */
  review: number
  /** The first few lines, for cards. */
  preview: { kind: 'heading' | 'item' | 'text'; text: string }[]
}

export interface Note extends NoteMeta {
  doc: JSONContent
  /** Fingerprints of the sentences that were checked. Missing in notes from before this was kept. */
  checked?: string[]
}

export interface Library {
  /** True until the first note is saved. */
  fresh: boolean
  folders: string[]
  notes: NoteMeta[]
}

export type Details = Partial<Pick<NoteMeta, 'name' | 'folder' | 'book' | 'tags' | 'pinned'>> & { trashed?: boolean }

const url = (id: string) => `/api/notes/${id}`

export const fetchLibrary = () => request<Library>('GET', '/api/notes')
export const fetchNote = (id: string) => request<Note>('GET', url(id))
export const saveNote = (id: string, content: { doc: JSONContent; text: string; rev: number; checked?: string[] }, keepalive = false) =>
  request<NoteMeta>('PUT', url(id), content, { keepalive })
export const changeDetails = (id: string, details: Details) => request<NoteMeta>('PATCH', url(id), details)
export const deleteForever = (id: string) => request<void>('DELETE', url(id))
export const addFolder = (name: string) => request<Library>('POST', '/api/folders', { name })
export const renameFolder = (name: string, to: string) =>
  request<Library>('POST', '/api/folders', { name, rename_to: to })
export const removeFolder = (name: string) => request<Library>('POST', '/api/folders/remove', { name })

export const titleOf = (note: NoteMeta) => note.name ?? (note.text.trim().split('\n')[0].slice(0, 120) || 'Untitled note')


export const byRecent = (a: NoteMeta, b: NoteMeta) =>
  Number(b.pinned) - Number(a.pinned) || b.updated.localeCompare(a.updated)

// The app was once called Margin. Its storage keys keep that name so nobody loses their settings.
const OLD_NOTE = 'margin.note'
const OLD_NOTE_MOVED = 'margin.note.moved'

/** The note from when the app kept a single one in the browser, if it hasn't been moved to a file yet. */
export function oldBrowserNote(): JSONContent | null {
  if (localStorage.getItem(OLD_NOTE_MOVED)) return null
  try {
    return JSON.parse(localStorage.getItem(OLD_NOTE) ?? 'null')
  } catch {
    return null
  }
}

/** The browser copy is left in place as a backup. */
export const markOldNoteMoved = () => localStorage.setItem(OLD_NOTE_MOVED, 'yes')

export const textOf = (node: JSONContent): string => {
  if (node.text !== undefined) return node.text
  const isBlock = node.type === 'doc' || node.type?.endsWith('List') || node.type === 'listItem'
  return (node.content ?? []).map(textOf).join(isBlock ? '\n' : '')
}
