import { useEffect, useRef } from 'react'
import { CHOICES, DEFAULTS, DELAY, SIZE, type Settings } from './settings'
import { IconButton } from './ui'

interface Props {
  settings: Settings
  onChange: (change: Partial<Settings>) => void
  onClose: () => void
}

type ChoiceKey = keyof typeof CHOICES

const NAMES: Record<string, string> = {
  system: 'Match computer',
  popup: 'Popup',
  bar: 'Top bar',
  own: 'Keep mine',
  'in-depth': 'In-depth',
}
export const nameOf = (value: string) => NAMES[value] ?? value[0].toUpperCase() + value.slice(1)

export function SettingsPanel({ settings, onChange, onClose }: Props) {
  const panel = useRef<HTMLElement>(null)
  useEffect(() => panel.current?.focus(), [])

  const choice = (key: ChoiceKey, legend: string, hint?: string) => (
    <fieldset className={`choice choice-${key}`}>
      <legend>{legend}</legend>
      <div className="segments">
        {CHOICES[key].map((value) => (
          <label key={value} data-accent={key === 'accent' ? value : undefined} title={nameOf(value)}>
            <input
              type="radio"
              name={key}
              checked={settings[key] === value}
              onChange={() => onChange({ [key]: value })}
              aria-label={nameOf(value)}
            />
            <span>{key === 'accent' ? '' : nameOf(value)}</span>
          </label>
        ))}
      </div>
      {hint && <p>{hint}</p>}
    </fieldset>
  )

  const slider = (key: 'size' | 'delay', label: string, range: { min: number; max: number }, unit: string, hint?: string) => (
    <div className="choice">
      <label className="slider">
        <span>
          {label} <output>{`${settings[key]} ${unit}`}</output>
        </span>
        <input type="range" {...range} step={1} value={settings[key]} onChange={(e) => onChange({ [key]: Number(e.target.value) })} />
      </label>
      {hint && <p>{hint}</p>}
    </div>
  )

  return (
    <aside
      ref={panel}
      className="settings"
      aria-label="Settings"
      tabIndex={-1}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <header>
        <h2>Settings</h2>
        <IconButton icon="close" label="Close settings" onClick={onClose} />
      </header>
      <div className="settings-body">
        <h3>Appearance</h3>
        {choice('theme', 'Theme')}
        {choice('accent', 'Accent colour')}
        {choice('font', 'Font')}
        {slider('size', 'Text size', SIZE, 'px')}
        {choice('width', 'Page width')}
        {choice('spacing', 'Line spacing')}
        {choice('tools', 'Formatting buttons', 'Show them when you select text, or in a slim bar above the note.')}
        <h3>AI</h3>
        {choice('tone', 'Rewrite tone')}
        {choice('length', 'Summary length')}
        {slider('delay', 'Auto-correct waits', DELAY, settings.delay === 1 ? 'second' : 'seconds', 'After you finish a sentence. A longer wait puts more sentences in one request, which uses less of your AI quota.')}
        <button
          type="button"
          className="button"
          onClick={() => onChange({ ...DEFAULTS, mode: settings.mode, sidebar: settings.sidebar })}
        >
          Reset to defaults
        </button>
      </div>
    </aside>
  )
}
