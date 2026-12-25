export const CHOICES = {
  theme: ['dark', 'light', 'system'],
  accent: ['blue', 'teal', 'violet', 'pink', 'orange', 'grey'],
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
  /** Seconds without typing before auto-correct looks at a paragraph. */
  delay: number
  sidebar: boolean
}

export const SIZE = { min: 15, max: 26 }
export const DELAY = { min: 1, max: 10 }

export const DEFAULTS: Settings = {
  theme: 'dark',
  accent: 'blue',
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

export function loadSettings(): Settings {
  const settings = { ...DEFAULTS }
  if (localStorage.getItem('margin.checkMode') === 'auto') settings.mode = 'auto' // from before there were settings
  let saved: Record<string, unknown>
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return settings
  }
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
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // The choices still hold until the page is closed.
  }
}

export function applySettings(settings: Settings) {
  const root = document.documentElement
  for (const key of ['theme', 'accent', 'font', 'width', 'spacing'] as const) root.dataset[key] = settings[key]
  root.style.setProperty('--note-size', `${settings.size / 16}rem`)
}
