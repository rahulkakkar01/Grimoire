import { ApiError, request } from './api'
import type { Reference } from './checks'

export interface Book {
  id: string
  title: string
  author: string
  status: 'reading' | 'finished'
  created: string
  /** Null when only the title is known. */
  kind: 'pdf' | 'epub' | 'text' | null
  /** Changes with every new cover. Null means Grimoire draws one. */
  cover: string | null
  /** A book with a file can be used once the AI has read all of it. */
  ready: boolean
  /** Parts read, and parts in total. */
  progress: [number, number] | null
  /** Why reading stopped. */
  problem: string | null
  /** Parts the AI couldn't read. */
  skipped: number
}

/** What to say about a book that can't be used yet. */
export const readingLabel = ({ progress, problem }: Book) =>
  problem ? 'Reading stopped' : `Reading… ${progress ? Math.round((100 * progress[0]) / progress[1]) : 0}%`

export interface PassageText {
  title: string
  label: string
  text: string
  cut_before: boolean
  cut_after: boolean
}

export const BOOK_FILES = '.pdf,.epub,.txt,.md'

export const fetchBooks = () => request<Book[]>('GET', '/api/books')
export const addBook = (title: string, author: string) => request<Book>('POST', '/api/books', { title, author })
export const changeBook = (id: string, change: Partial<Pick<Book, 'title' | 'author' | 'status'>>) =>
  request<Book>('PATCH', `/api/books/${id}`, change)
export const removeBook = (id: string) => request<void>('DELETE', `/api/books/${id}`)
export const readAgain = (id: string) => request<Book>('POST', `/api/books/${id}/read`)
export const useAnyway = (id: string) => request<Book>('POST', `/api/books/${id}/use`)
export const fetchPassage = ({ book, section, start }: Reference) =>
  request<PassageText>('GET', `/api/books/${book}/passage?section=${section}&start=${start}`)
export const fetchAbout = (id: string) => request<{ summary: string[]; points: string[] }>('GET', `/api/books/${id}/about`)
export const coverUrl = (book: Book) => `/api/books/${book.id}/cover?v=${book.cover}`

/** Add a book from a file, or give a book that has only a title its file. */
export async function uploadBook(file: File, details: { title?: string; author?: string; book?: string }): Promise<Book> {
  const query = new URLSearchParams({ filename: file.name })
  for (const [key, value] of Object.entries(details)) if (value) query.set(key, value)
  let response: Response
  try {
    response = await fetch(`/api/books/file?${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    })
  } catch {
    throw new ApiError("The file couldn't be sent. Make sure the Grimoire server is still running.", 0)
  }
  if (response.ok) return response.json()
  const detail = await response.json().then((b) => b.detail, () => null)
  throw new ApiError(typeof detail === 'string' ? detail : `The book couldn't be added (${response.status}).`, response.status)
}
