import { useEffect, useRef } from 'react'
import { Backdrop, ILLUSTRATIONS, PIXEL_ART, THEMES } from './Backdrop'
import { CHOICES, DEFAULTS, DELAY, SIZE, type Settings } from './settings'

interface Props {
  settings: Settings
  onChange: (change: Partial<Settings>) => void
  onClose: () => void
}

type ChoiceKey = Exclude<keyof typeof CHOICES, 'theme' | 'art'>

const NAMES: Record<string, string> = {
  system: 'Match computer',
  popup: 'Popup',
  bar: 'Top bar',
  own: 'Keep mine',
  'in-depth': 'In-depth',
}
export const nameOf = (value: string) => NAMES[value] ?? value[0].toUpperCase() + value.slice(1)

export function SettingsPanel({ settings, onChange, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])

  const choice = (key: ChoiceKey, legend: string, hint?: string) => (
    <fieldset className={`choice choice-${key}`}>
      <legend>{legend}</legend>
      <div className="segments">
        {CHOICES[key].map((value) => (
          <label key={value} title={nameOf(value)}>
            <input
              type="radio"
              name={key}
              checked={settings[key] === value}
              onChange={() => onChange({ [key]: value })}
              aria-label={nameOf(value)}
            />
            <span>{nameOf(value)}</span>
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

  const pictures = (legend: string, list: { id: Settings['art']; name: string }[]) => (
    <div role="group" aria-label={legend}>
      <h4>{legend}</h4>
      <div className="pictures">
        {list.map(({ id, name }) => (
          <button key={id} type="button" className="picture" aria-pressed={settings.art === id} onClick={() => onChange({ art: id })}>
            <span>
              <Backdrop art={id} theme={settings.theme} thumb />
            </span>
            {name}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <dialog
      ref={dialog}
      className="settings"
      aria-label="Settings"
      onClose={onClose}
      onPointerDown={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <div>
        <header>
          <h2>Settings</h2>
          <button type="button" className="button button-main" onClick={() => dialog.current!.close()}>
            Done
          </button>
        </header>
        <div className="settings-body">
          <section className="settings-look">
            <h3>Background</h3>
            <div role="group" aria-label="Colour">
              <h4>Colour</h4>
              <div className="colours">
                {THEMES.map(({ id, name, dot }) => (
                  <button key={id} type="button" className="button" aria-pressed={settings.theme === id} onClick={() => onChange({ theme: id })}>
                    <span style={{ background: dot }} /> {name}
                  </button>
                ))}
              </div>
            </div>
            {pictures('Pixel art', PIXEL_ART)}
            {pictures('Illustrations', ILLUSTRATIONS)}
            <button type="button" className="button" aria-pressed={settings.art === 'none'} onClick={() => onChange({ art: 'none' })}>
              No art, just the colour
            </button>
          </section>
          <section>
            <h3>Writing</h3>
            {choice('font', 'Font')}
            {slider('size', 'Text size', SIZE, 'px')}
            {choice('width', 'Page width')}
            {choice('spacing', 'Line spacing')}
            {choice('tools', 'Formatting buttons', 'Show them when you select text, or in a slim bar above the note.')}
          </section>
          <section>
            <h3>AI</h3>
            {choice('tone', 'Rewrite tone')}
            {choice('length', 'Summary length')}
            {slider('delay', 'Auto-correct waits', DELAY, settings.delay === 1 ? 'second' : 'seconds', 'After you finish a sentence. A longer wait puts more sentences in one request, which uses less of your AI quota.')}
          </section>
          <button
            type="button"
            className="button settings-reset"
            onClick={() => onChange({ ...DEFAULTS, mode: settings.mode, sidebar: settings.sidebar })}
          >
            Reset to defaults
          </button>
        </div>
      </div>
    </dialog>
  )
}
