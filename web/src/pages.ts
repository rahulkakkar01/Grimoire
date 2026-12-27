/** Which notes are listed. */
export type View = { kind: 'all' } | { kind: 'folder'; name: string } | { kind: 'tag'; name: string } | { kind: 'trash' }

const SIMPLE = ['overview', 'books', 'tasks', 'files', 'templates', 'notebook', 'tags', 'shared', 'help'] as const

export type Page =
  | { name: (typeof SIMPLE)[number] }
  | { name: 'notes'; view: View }
  | { name: 'note'; id: string }
  | { name: 'book'; id: string }

export const ALL_NOTES: Page = { name: 'notes', view: { kind: 'all' } }

/** Pages live in the address, so the browser's Back button works. */
export function toHash(page: Page): string {
  if (page.name === 'note' || page.name === 'book') return `#/${page.name}/${page.id}`
  if (page.name !== 'notes') return `#/${page.name}`
  const { view } = page
  return `#/notes${view.kind === 'all' ? '' : `/${view.kind}`}${'name' in view ? `/${encodeURIComponent(view.name)}` : ''}`
}

export function fromHash(hash: string): Page {
  const [name, first, second] = hash.replace(/^#\/?/, '').split('/')
  if ((name === 'note' || name === 'book') && first) return { name, id: first }
  if (name === 'notes') {
    if (first === 'trash') return { name, view: { kind: 'trash' } }
    if ((first === 'folder' || first === 'tag') && second) {
      try {
        return { name, view: { kind: first, name: decodeURIComponent(second) } }
      } catch {
        return ALL_NOTES
      }
    }
    return ALL_NOTES
  }
  return { name: SIMPLE.find((s) => s === name) ?? 'overview' }
}

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h ago`
  if (minutes < 60 * 24 * 7) return `${Math.floor(minutes / 1440)}d ago`
  return day.format(new Date(iso))
}
