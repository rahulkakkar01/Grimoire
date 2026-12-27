export const CHOICES = {
  theme: ['charcoal', 'plum', 'espresso', 'teal', 'soft'],
  art: ['hills', 'ship', 'cabin', 'nook', 'clouds', 'arctic', 'pond', 'library', 'stars', 'paper', 'none'],
  font: ['sans', 'serif', 'mono'],
  width: ['narrow', 'normal', 'wide'],
  spacing: ['compact', 'normal', 'relaxed'],
  tools: ['popup', 'bar'],
  tone: ['own', 'simple', 'professional', 'friendly'],
  length: ['short', 'medium', 'detailed'],
  depth: ['light', 'moderate', 'detailed', 'in-depth'],
  mode: ['selection', 'auto'],
} as const

type Choices = { [K in keyof typeof CHOICES]: (typeof CHOICES)[K][number] }

export interface Settings extends Choices {
  /** Note text size in pixels. */
  size: number
  /** Seconds auto-correct waits after a sentence is finished. */
  delay: number
  sidebar: boolean
}

export const SIZE = { min: 15, max: 26 }
export const DELAY = { min: 1, max: 10 }

export const DEFAULTS: Settings = {
  theme: 'charcoal',
  art: 'hills',
  font: 'sans',
  width: 'normal',
  spacing: 'normal',
  tools: 'popup',
  tone: 'own',
  length: 'medium',
  depth: 'moderate',
  mode: 'selection',
  size: 19,
  delay: 3,
  sidebar: true,
}

const KEY = 'margin.settings'
/** Goes up when the starting font changes, so a saved copy of the old one isn't mistaken for a choice. */
const FONTS = 2

export function loadSettings(): Settings {
  const settings = { ...DEFAULTS }
  if (localStorage.getItem('margin.checkMode') === 'auto') settings.mode = 'auto' // from before there were settings
  let saved: Record<string, unknown>
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return settings
  }
  if (saved.fonts !== FONTS && saved.font === 'serif') delete saved.font
  // Ignore anything this version doesn't understand.
  for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    const value = saved[key]
    const allowed = key in CHOICES ? (CHOICES[key as keyof Choices] as readonly unknown[]).includes(value) : true
    if (typeof value === typeof DEFAULTS[key] && allowed) Object.assign(settings, { [key]: value })
  }
  return settings
}

export function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...settings, fonts: FONTS }))
  } catch {
    // The choices still hold until the page is closed.
  }
}

export function applySettings(settings: Settings) {
  const root = document.documentElement
  for (const key of ['theme', 'font', 'width', 'spacing'] as const) root.dataset[key] = settings[key]
  root.style.setProperty('--note-size', `${settings.size / 16}rem`)
}
