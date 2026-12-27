import type { Page } from './pages'
import { ALL_NOTES } from './pages'
import { Icon, Menu, type IconName } from './ui'

interface Props {
  page: Page
  name: string
  settingsOpen: boolean
  onGo: (page: Page) => void
  onSearch: () => void
  onSettings: () => void
  onRename: () => void
  onTour: () => void
}

type Item = { label: string; icon: IconName; page: Page; also?: Page['name'][] }

const MAIN: Item[] = [
  { label: 'Overview', icon: 'home', page: { name: 'overview' } },
  { label: 'Notes', icon: 'notes', page: ALL_NOTES, also: ['note'] },
  { label: 'Books', icon: 'books', page: { name: 'books' }, also: ['book'] },
  { label: 'Tasks', icon: 'tasks', page: { name: 'tasks' } },
  { label: 'Files', icon: 'files', page: { name: 'files' } },
  { label: 'Templates', icon: 'templates', page: { name: 'templates' } },
]
const MORE: Item[] = [
  { label: 'Notebook', icon: 'folder', page: { name: 'notebook' } },
  { label: 'Tags', icon: 'tags', page: { name: 'tags' } },
  { label: 'Shared with me', icon: 'shared', page: { name: 'shared' } },
]

export const searchKeys = navigator.platform.startsWith('Mac') ? '⌘F' : 'Ctrl F'

export function Sidebar({ page, name, settingsOpen, onGo, onSearch, onSettings, onRename, onTour }: Props) {
  const list = (items: Item[]) => (
    <ul>
      {items.map(({ label, icon, page: target, also }) => (
        <li key={label}>
          <button
            type="button"
            className="nav-item"
            title={label}
            aria-current={page.name === target.name || also?.includes(page.name) ? 'page' : undefined}
            onClick={() => onGo(target)}
          >
            <Icon name={icon} /> <span>{label}</span>
          </button>
        </li>
      ))}
    </ul>
  )
  const shown = name || 'Grimoire'
  return (
    <nav className="sidebar" aria-label="Main" data-tour="sidebar">
      <Menu
        label="Your profile"
        className="profile"
        trigger={
          <>
            <span className="avatar">{[...shown][0].toUpperCase()}</span>
            <span className="profile-name">{shown}</span>
            <Icon name="updown" />
          </>
        }
      >
        {(close) => (
          <>
            <button type="button" onClick={() => (close(), onRename())}>
              Change name
            </button>
            <button type="button" onClick={() => (close(), onTour())}>
              Take the tour
            </button>
          </>
        )}
      </Menu>
      <button type="button" className="quick-search" title={`Quick Search (${searchKeys})`} onClick={onSearch}>
        <Icon name="search" /> <span>Quick Search</span> <kbd>{searchKeys}</kbd>
      </button>
      <hr />
      {list(MAIN)}
      <hr />
      {list(MORE)}
      <ul className="nav-end">
        <li data-tour="settings">
          <button type="button" className="nav-item" title="Settings" aria-pressed={settingsOpen} onClick={onSettings}>
            <Icon name="settings" /> <span>Settings</span>
          </button>
        </li>
        <li>
          <button
            type="button"
            className="nav-item"
            title="Help Center"
            aria-current={page.name === 'help' ? 'page' : undefined}
            onClick={() => onGo({ name: 'help' })}
          >
            <Icon name="help" /> <span>Help Center</span>
          </button>
        </li>
      </ul>
    </nav>
  )
}
