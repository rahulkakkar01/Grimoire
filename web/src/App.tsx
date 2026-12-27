import type { JSONContent } from '@tiptap/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CommandMenu, type Command } from './CommandMenu'
import {
  addFolder,
  byRecent,
  changeDetails,
  deleteForever,
  fetchLibrary,
  fetchNote,
  markOldNoteMoved,
  oldBrowserNote,
  removeFolder,
  renameFolder,
  saveNote,
  textOf,
  type Details,
  type Library,
  type Note,
  type NoteMeta,
} from './library'
import { messageOf, NoteEditor, type EditorAction, type EditorHandle } from './NoteEditor'
import type { Move } from './noteSaver'
import { textToBlocks } from './noteText'
import { applySettings, loadSettings, saveSettings, type Settings } from './settings'
import { SettingsPanel } from './SettingsPanel'
import { Sidebar, type View } from './Sidebar'
import { Tour } from './Tour'
import { IconButton } from './ui'
import { WELCOME } from './welcome'

const LAST_NOTE = 'margin.last'
const TOUR_DONE = 'margin.toured'
const EMPTY: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }

const isPhone = () => matchMedia('(max-width: 48rem)').matches
const create = (doc: JSONContent) => saveNote(crypto.randomUUID(), { doc, text: textOf(doc), rev: 0 })

/** Load every note, adding the welcome note and the old browser note when they're due. */
async function prepareLibrary(): Promise<{ library: Library; first: string | null }> {
  const library = await fetchLibrary()
  let first = localStorage.getItem(LAST_NOTE)
  if (library.fresh) {
    const welcome = await create({ type: 'doc', content: textToBlocks(WELCOME) })
    library.notes.push(welcome)
    first = welcome.id
  }
  const old = oldBrowserNote()
  if (old) {
    if (textOf(old).trim()) library.notes.push(await create(old))
    markOldNoteMoved()
  }
  return { library, first }
}

export function App() {
  const [settings, setSettings] = useState(loadSettings)
  const [library, setLibrary] = useState<Library | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const [editorKey, setEditorKey] = useState(0) // a new editor for each note that's opened
  const opening = useRef(0)
  const [view, setView] = useState<View>({ kind: 'all' })
  const [sidebar, setSidebar] = useState(() => settings.sidebar && !isPhone())
  const [focus, setFocus] = useState(false)
  const [panel, setPanel] = useState<'settings' | 'commands' | null>(null)
  const [touring, setTouring] = useState(() => !localStorage.getItem(TOUR_DONE))
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null)
  const editor = useRef<EditorHandle>(null)

  const say = useCallback((text: string, isError = false) => setNotice({ text, isError }), [])
  useEffect(() => {
    if (!notice || notice.isError) return
    const timer = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(timer)
  }, [notice])

  const changeSettings = useCallback((change: Partial<Settings>) => setSettings((old) => ({ ...old, ...change })), [])
  useEffect(() => {
    applySettings(settings)
    saveSettings(settings)
  }, [settings])

  const putMeta = useCallback((meta: NoteMeta) => {
    setLibrary((old) => old && { ...old, fresh: false, notes: [...old.notes.filter((n) => n.id !== meta.id), meta] })
  }, [])

  /** Save the open note. False if it has to stay open. */
  const leaveNote = useCallback(async () => {
    if (!editor.current || (await editor.current.flush())) return true
    say("This note isn't saved yet, so it has to stay open. Make sure the Grimoire server is running.", true)
    return false
  }, [say])

  const show = useCallback(
    async (id: string) => {
      const turn = ++opening.current
      const next = await fetchNote(id)
      // Typing can go on while the next note loads, and another note may have been picked meanwhile.
      if (!(await leaveNote()) || turn !== opening.current) return
      localStorage.setItem(LAST_NOTE, id)
      setNote(next)
      setEditorKey(turn)
    },
    [leaveNote],
  )

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const { library, first } = await prepareLibrary()
      const live = library.notes.filter((n) => !n.deleted).sort(byRecent)
      let open = live.find((n) => n.id === first) ?? live[0]
      if (!open) {
        open = await create(EMPTY)
        library.notes.push(open)
      }
      await show(open.id)
      setLibrary(library)
    } catch (error) {
      setLoadError(messageOf(error))
    }
  }, [show])
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void load()
  }, [load])

  /** Run something that talks to the server, and say so if it fails. */
  const attempt = async (work: () => Promise<void>) => {
    try {
      await work()
    } catch (error) {
      say(messageOf(error), true)
    }
  }

  /** The open text was kept as a new note. The same editor carries on with it. */
  const followMove = ({ from, to, reason }: Move) => {
    setNote((open) => (open?.id === from ? { ...open, ...to } : open))
    if (localStorage.getItem(LAST_NOTE) === from) localStorage.setItem(LAST_NOTE, to.id)
    if (reason === 'deleted elsewhere') {
      setLibrary((old) => old && { ...old, notes: old.notes.filter((n) => n.id !== from) })
      say('This note was deleted somewhere else. Your text was kept as a new note.', true)
    } else {
      say('This note was also changed in another tab. Your version was kept as a separate note.', true)
      void attempt(async () => {
        const { doc: _, ...theirs } = await fetchNote(from)
        putMeta(theirs)
      })
    }
  }

  const openNote = (id: string) =>
    attempt(async () => {
      if (isPhone()) setSidebar(false)
      if (id !== note?.id && (await leaveNote())) await show(id)
    })

  const newNote = () =>
    attempt(async () => {
      if (!(await leaveNote())) return
      let meta = await create(EMPTY)
      if (view.kind === 'folder') meta = await changeDetails(meta.id, { folder: view.name })
      else if (view.kind === 'tag') meta = await changeDetails(meta.id, { tags: [view.name] })
      else setView({ kind: 'all' })
      putMeta(meta)
      if (isPhone()) setSidebar(false)
      await show(meta.id)
    })

  const changeNote = (id: string, details: Details) =>
    attempt(async () => {
      const closing = details.trashed && id === note?.id
      if (closing && !(await leaveNote())) return
      putMeta(await changeDetails(id, details))
      if (details.trashed) say('Moved to Trash. You can restore it from there for 30 days.')
      if (!closing) return
      const next = library!.notes.filter((n) => !n.deleted && n.id !== id).sort(byRecent)[0]
      if (next) return show(next.id)
      const blank = await create(EMPTY)
      putMeta(blank)
      await show(blank.id)
    })

  const deleteNote = (id: string) =>
    attempt(async () => {
      await deleteForever(id)
      setLibrary((old) => old && { ...old, notes: old.notes.filter((n) => n.id !== id) })
    })

  const changeFolders = (work: () => Promise<Library>, next?: View) =>
    attempt(async () => {
      setLibrary(await work())
      if (next) setView(next)
    })

  const toggleSidebar = () => {
    setSidebar(!sidebar)
    if (!isPhone()) changeSettings({ sidebar: !sidebar })
  }
  const toggleSettings = () => setPanel((open) => (open === 'settings' ? null : 'settings'))
  const act = (action: EditorAction) => () => editor.current?.run(action)

  const commands: Command[] = [
    { name: 'New note', keys: 'Alt+N', run: newNote },
    { name: 'Check selected text', keys: 'Ctrl+Enter', run: act('check') },
    { name: 'Check unchecked text', run: act('check-rest') },
    { name: 'Recheck whole note', run: act('recheck') },
    { name: 'Go to the next thing to review', keys: 'Ctrl+.', run: act('review') },
    { name: 'Summarise', run: act('summarise') },
    { name: 'Rewrite', run: act('rewrite') },
    { name: 'Expand', run: act('expand') },
    { name: 'Prettify', run: act('prettify') },
    { name: focus ? 'Leave focus mode' : 'Focus mode', keys: 'Ctrl+Shift+F', run: () => setFocus(!focus) },
    { name: sidebar ? 'Hide sidebar' : 'Show sidebar', keys: 'Ctrl+\\', run: toggleSidebar },
    { name: 'Settings', keys: 'Ctrl+,', run: () => setPanel('settings') },
    { name: 'Download as Markdown', run: act('markdown') },
    { name: 'Print or save as PDF', run: act('pdf') },
    { name: 'Copy with formatting', run: act('copy') },
    { name: 'Take the tour', run: () => (setFocus(false), setTouring(true)) },
  ]

  const onKey = useRef((_: KeyboardEvent) => {})
  onKey.current = (e) => {
    if (panel === 'commands' || !note) return
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey
    const key = e.key.toLowerCase()
    const action =
      ctrl && !e.shiftKey && key === 'k' ? () => setPanel('commands')
      : ctrl && !e.shiftKey && key === '\\' ? toggleSidebar
      : ctrl && !e.shiftKey && key === ',' ? toggleSettings
      : ctrl && !e.shiftKey && key === '.' ? act('review')
      : ctrl && e.shiftKey && key === 'f' ? () => setFocus(!focus)
      : e.altKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyN' ? newNote
      : null
    if (action) {
      e.preventDefault()
      void action()
    } else if (key === 'escape' && focus && !(e.target as Element).closest('.card, .draft')) setFocus(false)
  }
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e)
    addEventListener('keydown', listener)
    return () => removeEventListener('keydown', listener)
  }, [])

  if (!library || !note) {
    return (
      <div className="loading" role="status">
        {loadError ? (
          <>
            <p>{loadError}</p>
            <button type="button" className="button button-main" onClick={load}>
              Try again
            </button>
          </>
        ) : (
          <p>Opening your notes…</p>
        )}
      </div>
    )
  }

  const showSidebar = sidebar && !focus
  return (
    <div className={`app${showSidebar ? ' with-sidebar' : ''}${focus ? ' is-focused' : ''}`}>
      {showSidebar && (
        <>
          <Sidebar
            library={library}
            currentId={note.id}
            view={view}
            onView={setView}
            onOpen={openNote}
            onNew={newNote}
            onHide={toggleSidebar}
            onChange={changeNote}
            onDeleteForever={deleteNote}
            onAddFolder={(name) => changeFolders(() => addFolder(name), { kind: 'folder', name })}
            onRenameFolder={(name, to) => changeFolders(() => renameFolder(name, to), { kind: 'folder', name: to })}
            onRemoveFolder={(name) => changeFolders(() => removeFolder(name), { kind: 'all' })}
          />
          <div className="sidebar-shade" onClick={() => setSidebar(false)} />
        </>
      )}

      <NoteEditor
        key={editorKey}
        ref={editor}
        note={note}
        meta={library.notes.find((n) => n.id === note.id) ?? note}
        settings={settings}
        onSettings={changeSettings}
        onSaved={putMeta}
        onMoved={followMove}
        say={say}
        leading={!sidebar && <IconButton icon="sidebar" label="Show sidebar" keys="Ctrl+\" onClick={toggleSidebar} />}
        trailing={
          <>
            <IconButton icon="search" label="Find a note or command" keys="Ctrl+K" onClick={() => setPanel('commands')} />
            <IconButton icon="focus" label="Focus mode" keys="Ctrl+Shift+F" onClick={() => setFocus(true)} />
            <span data-tour="settings">
              <IconButton icon="settings" label="Settings" keys="Ctrl+," pressed={panel === 'settings'} onClick={toggleSettings} />
            </span>
          </>
        }
      />

      {focus && (
        <button type="button" className="button button-quiet leave-focus" onClick={() => setFocus(false)}>
          Leave focus mode (Esc)
        </button>
      )}
      {panel === 'settings' && (
        <SettingsPanel settings={settings} onChange={changeSettings} onClose={() => setPanel(null)} />
      )}
      {panel === 'commands' && (
        <CommandMenu commands={commands} notes={library.notes} onOpenNote={openNote} onClose={() => setPanel(null)} />
      )}
      {touring && !focus && (
        <Tour
          onDone={() => {
            localStorage.setItem(TOUR_DONE, 'yes')
            setTouring(false)
          }}
        />
      )}
      {notice && (
        <div className={notice.isError ? 'notice notice-error' : 'notice'} role={notice.isError ? 'alert' : 'status'}>
          <p>{notice.text}</p>
          <button type="button" className="button button-quiet" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}
