import type { Page } from './pages'
import { ALL_NOTES } from './pages'
import { Icon, Menu, type IconName } from './ui'

interface Props {
  page: Page
  settingsOpen: boolean
  onGo: (page: Page) => void
  onSearch: () => void
  onSettings: () => void
  onRename: () => void
  onTour: () => void
}

type Item = { label: string; icon: IconName; page: Page; also?: Page['name'][] }

const ITEMS: Item[] = [
  { label: 'Overview', icon: 'home', page: { name: 'overview' } },
  { label: 'Notes', icon: 'notes', page: ALL_NOTES, also: ['note'] },
  { label: 'Books', icon: 'books', page: { name: 'books' }, also: ['book'] },
  { label: 'Tasks', icon: 'tasks', page: { name: 'tasks' } },
  { label: 'Notebooks', icon: 'folder', page: { name: 'notebook' } },
  { label: 'Tags', icon: 'tags', page: { name: 'tags' } },
  { label: 'Help', icon: 'help', page: { name: 'help' } },
]

export const searchKeys = navigator.platform.startsWith('Mac') ? '⌘F' : 'Ctrl F'

export function Sidebar({ page, settingsOpen, onGo, onSearch, onSettings, onRename, onTour }: Props) {
  const list = (
    <ul>
      {ITEMS.map(({ label, icon, page: target, also }) => (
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
  return (
    <nav className="sidebar" aria-label="Main" data-tour="sidebar">
      <Menu
        label="Your name and the tour"
        className="profile"
        trigger={
          <>
            <span className="avatar">G</span>
            <span className="profile-name">Grimoire</span>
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
        <Icon name="search" /> <span>Search</span> <kbd>{searchKeys}</kbd>
      </button>
      {list}
      <ul className="nav-end">
        <li data-tour="settings">
          <button type="button" className="nav-item" title="Settings" aria-pressed={settingsOpen} onClick={onSettings}>
            <Icon name="settings" /> <span>Settings</span>
          </button>
        </li>
      </ul>
    </nav>
  )
}
