import type { CheckResult } from './checks'
import type { Settings } from './settings'

export type WritingAction = 'summarise' | 'rewrite' | 'expand' | 'prettify'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

interface Options {
  signal?: AbortSignal
  /** Let the request finish even if the page is closing. */
  keepalive?: boolean
}

export async function request<T>(method: string, path: string, body?: unknown, options: Options = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...options,
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new ApiError("Can't reach the Grimoire server. Make sure it's still running.", 0)
  }
  if (response.ok) return response.status === 204 ? (undefined as T) : response.json()
  const detail = await response.json().then((b) => b.detail, () => null)
  const message = typeof detail === 'string' ? detail : `The Grimoire server had a problem (${response.status}).`
  throw new ApiError(message, response.status)
}

export const checkText = (text: string, context: string, book: string | null) =>
  request<CheckResult>('POST', '/api/check', { text, context, book })

/** Several sentences in one request. A result is null if the AI skipped that sentence. */
export const checkSentences = (sentences: string[], context: string, proofread: boolean, book: string | null) =>
  request<{ results: (CheckResult | null)[] }>('POST', '/api/check-sentences', { sentences, context, proofread, book }).then(
    (r) => r.results,
  )

/** A heading that says what the text is about. */
export const writeHeading = (text: string) => request<{ text: string }>('POST', '/api/heading', { text }).then((r) => r.text)

export const writeText = (
  action: WritingAction,
  text: string,
  { tone, length, depth }: Pick<Settings, 'tone' | 'length' | 'depth'>,
  signal: AbortSignal,
) => request<{ text: string }>('POST', `/api/${action}`, { text, tone, length, depth }, { signal }).then((r) => r.text)
