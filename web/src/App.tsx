import type { JSONContent } from '@tiptap/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Backdrop } from './Backdrop'
import { BookPage, BooksPage } from './BookPages'
import { addBook, changeBook, fetchBooks, readAgain, removeBook, uploadBook, useAnyway, type Book } from './books'
import { CommandMenu, type Command } from './CommandMenu'
import { BookForm, NameForm, NewTaskForm } from './forms'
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
import { ComingSoon, FoldersPage, HelpPage, NotesPage, TagsPage } from './NotePages'
import type { NoteActions } from './NoteCard'
import type { Move } from './noteSaver'
import { textToBlocks } from './noteText'
import { Overview } from './Overview'
import { ALL_NOTES, fromHash, toHash, type Page } from './pages'
import { applySettings, loadSettings, saveSettings, type Settings } from './settings'
import { SettingsPanel } from './SettingsPanel'
import { Sidebar } from './Sidebar'
import { TaskList, type TaskActions } from './Tasks'
import { Tour } from './Tour'
import { BackLink, IconButton, Logo } from './ui'
import { WELCOME } from './welcome'
import { addTask, changeTask, fetchWorkspace, removeTask, saveName, saveScratch, type Workspace } from './workspace'

const TOUR_DONE = 'margin.toured'

type FormName = { kind: 'book'; book: Book | null } | { kind: 'task' } | { kind: 'name' }

/** An empty heading, which the AI fills from the text, and a line to write on. */
const BLANK: JSONContent = { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 } }, { type: 'paragraph' }] }

const create = (doc: JSONContent) => saveNote(crypto.randomUUID(), { doc, text: textOf(doc), rev: 0 })

/** Load every note, adding the welcome note and the old browser note when they're due. */
async function prepareLibrary(): Promise<Library> {
  const library = await fetchLibrary()
  if (library.fresh) library.notes.push(await create({ type: 'doc', content: textToBlocks(WELCOME) }))
  const old = oldBrowserNote()
  if (old) {
    if (textOf(old).trim()) library.notes.push(await create(old))
    markOldNoteMoved()
  }
  return library
}

export function App() {
  const [settings, setSettings] = useState(loadSettings)
  const [library, setLibrary] = useState<Library | null>(null)
  const [books, setBooks] = useState<Book[]>([])
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [page, setPage] = useState<Page>(() => fromHash(location.hash))
  const [note, setNote] = useState<Note | null>(null)
  const [editorKey, setEditorKey] = useState(0) // a new editor for each note that's opened
  const opening = useRef(0)
  const shownHash = useRef('')
  const [menuOpen, setMenuOpen] = useState(false) // the sidebar on phones
  const [focus, setFocus] = useState(false)
  const [panel, setPanel] = useState<'settings' | 'commands' | null>(null)
  const [form, setForm] = useState<FormName | null>(null)
  const [touring, setTouring] = useState(() => !localStorage.getItem(TOUR_DONE))
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null)
  const editor = useRef<EditorHandle>(null)
  const main = useRef<HTMLDivElement>(null)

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
  const putBook = (book: Book) =>
    setBooks((old) => [...old.filter((b) => b.id !== book.id), book].sort((a, b) => b.created.localeCompare(a.created)))

  // Follow books that are being read, and say when one can be used.
  const reading = books.some((b) => !b.ready && !b.problem)
  useEffect(() => {
    if (!reading) return
    const timer = setInterval(async () => {
      const next = await fetchBooks().catch(() => null)
      if (!next) return
      setBooks((old) => {
        const done = next.find((b) => b.ready && old.some((o) => o.id === b.id && !o.ready))
        if (done) setTimeout(() => say(`${done.title} has been read. You can use it in your notes now.`))
        return next
      })
    }, 3000)
    return () => clearInterval(timer)
  }, [reading, say])

  /** Save the open note. False if it has to stay open. */
  const leaveNote = useCallback(async () => {
    if (!editor.current || (await editor.current.flush())) return true
    say("This note isn't saved yet, so it has to stay open. Make sure the Grimoire server is running.", true)
    return false
  }, [say])

  // --- Pages ---

  /** Show whatever the address says. */
  const follow = useCallback(async () => {
    const turn = ++opening.current
    const next = fromHash(location.hash)
    try {
      const opened = next.name === 'note' ? await fetchNote(next.id) : null
      // Typing can go on while the next page loads, and another page may have been picked meanwhile.
      const free = await leaveNote()
      if (turn !== opening.current) return
      if (!free) return history.replaceState(null, '', shownHash.current)
      shownHash.current = toHash(next)
      setNote(opened)
      setEditorKey(turn)
      setPage(next)
      setMenuOpen(false)
      if (next.name !== 'note') setFocus(false)
      main.current?.scrollTo(0, 0)
    } catch (error) {
      if (turn !== opening.current) return
      say(messageOf(error), true)
      if (shownHash.current) history.replaceState(null, '', shownHash.current)
      else location.hash = '#/overview'
    }
  }, [leaveNote, say])

  const go = useCallback((next: Page) => {
    if (toHash(next) !== location.hash) location.hash = toHash(next)
    else setMenuOpen(false)
  }, [])
  const openNote = (id: string) => go({ name: 'note', id })

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const [notes, shelf, desk] = await Promise.all([prepareLibrary(), fetchBooks(), fetchWorkspace()])
      setLibrary(notes)
      setBooks(shelf)
      setWorkspace(desk)
      if (desk.name === null) setForm({ kind: 'name' })
      await follow()
    } catch (error) {
      setLoadError(messageOf(error))
    }
  }, [follow])
  const started = useRef(false)
  useEffect(() => {
    if (!started.current) void load()
    started.current = true
    addEventListener('hashchange', follow)
    return () => removeEventListener('hashchange', follow)
  }, [load, follow])

  // --- Changes ---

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
    if (shownHash.current === toHash({ name: 'note', id: from })) {
      shownHash.current = toHash({ name: 'note', id: to.id })
      if (location.hash === toHash({ name: 'note', id: from })) history.replaceState(null, '', shownHash.current)
    }
    if (reason === 'deleted elsewhere') {
      setLibrary((old) => old && { ...old, notes: old.notes.filter((n) => n.id !== from) })
      say('This note was deleted somewhere else. Your text was kept as a new note.', true)
    } else {
      say('This note was also changed in another tab. Your version was kept as a separate note.', true)
      void attempt(async () => {
        const { doc: _, checked: __, ...theirs } = await fetchNote(from)
        putMeta({ ...(library!.notes.find((n) => n.id === from) ?? to), ...theirs })
      })
    }
  }

  const creating = useRef(false)
  /** Open a blank note at once, about the book or in the notebook that's on screen. */
  const newNote = async () => {
    if (creating.current) return
    creating.current = true
    const current = library?.notes.find((n) => n.id === note?.id)
    const wanted = page.name === 'book' ? page.id : current?.book
    const book = books.find((b) => b.id === wanted && b.ready)?.id ?? null
    const folder = page.name === 'notes' && page.view.kind === 'folder' ? page.view.name : null
    // Use a note that was never written in, so opening one by mistake leaves nothing behind.
    const unused = library?.notes.find((n) => n !== current && !n.deleted && !n.name && !n.text.trim() && !n.tags.length && !n.pinned)
    await attempt(async () => {
      let meta = unused ? await saveNote(unused.id, { doc: BLANK, text: textOf(BLANK), rev: unused.rev }) : await create(BLANK)
      if (meta.book !== book || meta.folder !== folder) meta = await changeDetails(meta.id, { book, folder })
      putMeta(meta)
      openNote(meta.id)
    })
    creating.current = false
  }

  const changeNote = (id: string, details: Details) =>
    attempt(async () => {
      putMeta(await changeDetails(id, details))
      if (details.trashed) say('Moved to Trash. You can restore it from there for 30 days.')
    })

  const deleteNote = (id: string) =>
    attempt(async () => {
      await deleteForever(id)
      setLibrary((old) => old && { ...old, notes: old.notes.filter((n) => n.id !== id) })
    })

  const changeFolders = (work: () => Promise<Library>) => attempt(async () => setLibrary(await work()))

  const saveBook = async (old: Book | null, { title, author, file }: { title: string; author: string; file: File | null }) => {
    const book = old ? await changeBook(old.id, { title, author }) : file ? await uploadBook(file, { title, author }) : await addBook(title, author)
    putBook(book)
    if (!old) go({ name: 'book', id: book.id })
  }

  const dropBook = (id: string) =>
    attempt(async () => {
      await removeBook(id)
      setBooks((old) => old.filter((b) => b.id !== id))
      setLibrary((old) => old && { ...old, notes: old.notes.map((n) => (n.book === id ? { ...n, book: null } : n)) })
      go({ name: 'books' })
    })

  const toggleSidebar = () => changeSettings({ sidebar: !settings.sidebar })
  const toggleSettings = () => (setMenuOpen(false), setPanel((open) => (open === 'settings' ? null : 'settings')))
  const startTour = () => (go({ name: 'overview' }), setTouring(true))
  const act = (action: EditorAction) => () => editor.current?.run(action)
  const inNote = Boolean(note)
  const hasSidebar = page.name !== 'note' && page.name !== 'book'
  const commands: Command[] = [
    { name: 'New note', keys: 'Alt+N', run: newNote },
    { name: 'New book', run: () => setForm({ kind: 'book', book: null }) },
    { name: 'New task', run: () => setForm({ kind: 'task' }) },
    ...(inNote
      ? [
          { name: 'Check selected text', keys: 'Ctrl+Enter', run: act('check') },
          { name: 'Check unchecked text', run: act('check-rest') },
          { name: 'Recheck whole note', run: act('recheck') },
          { name: 'Go to the next thing to review', keys: 'Ctrl+.', run: act('review') },
          { name: 'Summarise', run: act('summarise') },
          { name: 'Rewrite', run: act('rewrite') },
          { name: 'Expand', run: act('expand') },
          { name: 'Prettify', run: act('prettify') },
          { name: focus ? 'Leave focus mode' : 'Focus mode', keys: 'Ctrl+Shift+F', run: () => setFocus(!focus) },
          { name: 'Download as Markdown', run: act('markdown') },
          { name: 'Print or save as PDF', run: act('pdf') },
          { name: 'Copy with formatting', run: act('copy') },
        ]
      : []),
    { name: 'Go to Overview', run: () => go({ name: 'overview' }) },
    { name: 'Go to Notes', run: () => go(ALL_NOTES) },
    { name: 'Go to Books', run: () => go({ name: 'books' }) },
    { name: 'Go to Tasks', run: () => go({ name: 'tasks' }) },
    { name: 'Go to Trash', run: () => go({ name: 'notes', view: { kind: 'trash' } }) },
    ...(hasSidebar
      ? [{ name: settings.sidebar ? 'Make the sidebar smaller' : 'Make the sidebar bigger', keys: 'Ctrl+\\', run: toggleSidebar }]
      : []),
    { name: 'Settings', keys: 'Ctrl+,', run: () => setPanel('settings') },
    { name: 'Take the tour', run: startTour },
  ]

  const onKey = useRef((_: KeyboardEvent) => {})
  onKey.current = (e) => {
    if (panel === 'commands' || form || !library) return
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey
    const key = e.key.toLowerCase()
    const action =
      ctrl && !e.shiftKey && (key === 'k' || key === 'f') ? () => setPanel('commands')
      : ctrl && !e.shiftKey && key === '\\' && hasSidebar ? toggleSidebar
      : ctrl && !e.shiftKey && key === ',' ? toggleSettings
      : ctrl && !e.shiftKey && key === '.' && inNote ? act('review')
      : ctrl && e.shiftKey && key === 'f' && inNote ? () => setFocus(!focus)
      : e.altKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyN' && !e.repeat ? newNote
      : null
    if (action) {
      e.preventDefault()
      action()
    } else if (key === 'escape' && !(e.target as Element).closest?.('.card, .draft, .settings, .menu')) {
      if (menuOpen) setMenuOpen(false)
      else if (focus) setFocus(false)
    }
  }
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e)
    addEventListener('keydown', listener)
    return () => removeEventListener('keydown', listener)
  }, [])

  if (!library || !workspace || !shownHash.current) {
    return (
      <div className="loading" role="status">
        <Logo size={96} />
        <strong>Grimoire</strong>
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

  const live = library.notes.filter((n) => !n.deleted)
  const name = workspace.name ?? ''
  const noteActions: NoteActions = {
    folders: library.folders,
    books,
    onOpen: openNote,
    onChange: changeNote,
    onDeleteForever: deleteNote,
  }
  const taskActions: TaskActions = {
    notes: live,
    onOpenNote: openNote,
    onAdd: async (title) => {
      try {
        setWorkspace(await addTask(title))
      } catch (error) {
        say(messageOf(error), true)
        throw error
      }
    },
    onToggle: (task) => attempt(async () => setWorkspace(await changeTask(task.id, { done: !task.done }))),
    onRemove: (task) => attempt(async () => setWorkspace(await removeTask(task.id))),
  }

  const show = () => {
    switch (page.name) {
      case 'note':
        return (
          note && (
            <NoteEditor
              key={editorKey}
              ref={editor}
              note={note}
              meta={library.notes.find((n) => n.id === note.id) ?? note}
              settings={settings}
              books={books}
              onBook={(book) => changeNote(note.id, { book })}
              onSettings={changeSettings}
              onSaved={putMeta}
              onMoved={followMove}
              say={say}
              leading={<BackLink />}
              trailing={
                <>
                  <IconButton icon="settings" label="Settings" keys="Ctrl+," onClick={toggleSettings} />
                  <IconButton icon="focus" label="Focus mode" keys="Ctrl+Shift+F" onClick={() => setFocus(true)} />
                </>
              }
            />
          )
        )
      case 'overview':
        return (
          <Overview
            name={name}
            notes={live}
            books={books}
            tasks={workspace.tasks}
            scratch={workspace.scratch}
            onOpenNote={openNote}
            taskActions={taskActions}
            onOpenBook={(id) => go({ name: 'book', id })}
            onNew={(what) => (what === 'note' ? newNote() : setForm(what === 'book' ? { kind: 'book', book: null } : { kind: 'task' }))}
            onScratch={async (text, keepalive) => {
              try {
                setWorkspace(await saveScratch(text, keepalive && text.length < 15_000))
              } catch (error) {
                say(`The scratch pad isn't saved. ${messageOf(error)}`, true)
                throw error
              }
            }}
          />
        )
      case 'notes':
        return (
          <NotesPage view={page.view} notes={library.notes} actions={noteActions} onView={(view) => go({ name: 'notes', view })} onNew={newNote} />
        )
      case 'books':
        return (
          <BooksPage books={books} notes={live} onOpen={(id) => go({ name: 'book', id })} onNew={() => setForm({ kind: 'book', book: null })} />
        )
      case 'book': {
        const book = books.find((b) => b.id === page.id)
        if (!book) return <div className="content"><p className="empty">This book was removed.</p></div>
        return (
          <BookPage
            key={book.id}
            book={book}
            notes={live}
            onOpenNote={openNote}
            onSettings={toggleSettings}
            onNewNote={newNote}
            onEdit={() => setForm({ kind: 'book', book })}
            onStatus={(status) => attempt(async () => putBook(await changeBook(book.id, { status })))}
            onReadAgain={() => attempt(async () => putBook(await readAgain(book.id)))}
            onUseAnyway={() => attempt(async () => putBook(await useAnyway(book.id)))}
            onFile={(file) => attempt(async () => putBook(await uploadBook(file, { book: book.id })))}
            onRemove={() => dropBook(book.id)}
          />
        )
      }
      case 'tasks':
        return (
          <div className="content">
            <header className="page-head">
              <h1>Tasks</h1>
            </header>
            <section className="panel">
              <TaskList tasks={workspace.tasks} actions={taskActions} />
            </section>
          </div>
        )
      case 'notebook':
        return (
          <FoldersPage
            folders={library.folders}
            notes={live}
            onOpen={(folder) => go({ name: 'notes', view: { kind: 'folder', name: folder } })}
            onAdd={(folder) => changeFolders(() => addFolder(folder))}
            onRename={(folder, to) => changeFolders(() => renameFolder(folder, to))}
            onRemove={(folder) => changeFolders(() => removeFolder(folder))}
          />
        )
      case 'tags':
        return <TagsPage notes={live} onOpen={(tag) => go({ name: 'notes', view: { kind: 'tag', name: tag } })} />
      case 'help':
        return <HelpPage />
      default:
        return <ComingSoon page={page.name} />
    }
  }

  return (
    <div className={`app${settings.sidebar ? '' : ' small-sidebar'}${hasSidebar ? '' : ' no-sidebar'}${focus ? ' is-focused' : ''}${menuOpen ? ' menu-open' : ''}`}>
      <Backdrop art={settings.art} theme={settings.theme} />
      <Sidebar
        page={page}
        settingsOpen={panel === 'settings'}
        onGo={go}
        onSearch={() => (setMenuOpen(false), setPanel('commands'))}
        onSettings={toggleSettings}
        onRename={() => setForm({ kind: 'name' })}
        onTour={startTour}
      />
      <div className="sidebar-shade" onClick={() => setMenuOpen(false)} />
      <div className="main" ref={main}>
        <div className="phone-bar">
          <IconButton icon="menu" label="Open the menu" onClick={() => setMenuOpen(true)} />
          <strong>
            <Logo size={32} /> Grimoire
          </strong>
          <IconButton icon="search" label="Quick Search" onClick={() => setPanel('commands')} />
        </div>
        {show()}
      </div>

      {focus && (
        <button type="button" className="button button-quiet leave-focus" onClick={() => setFocus(false)}>
          Leave focus mode (Esc)
        </button>
      )}
      {panel === 'settings' && <SettingsPanel settings={settings} onChange={changeSettings} onClose={() => setPanel(null)} />}
      {panel === 'commands' && (
        <CommandMenu
          commands={commands}
          notes={[...live].sort(byRecent)}
          books={books}
          tasks={workspace.tasks}
          onOpenNote={openNote}
          onOpenBook={(id) => go({ name: 'book', id })}
          onOpenTasks={() => go({ name: 'tasks' })}
          onClose={() => setPanel(null)}
        />
      )}
      {form?.kind === 'book' && <BookForm book={form.book} onSave={(details) => saveBook(form.book, details)} onClose={() => setForm(null)} />}
      {form?.kind === 'task' && (
        <NewTaskForm
          notes={[...live].sort(byRecent)}
          onCreate={async (title, from) => setWorkspace(await addTask(title, from))}
          onClose={() => setForm(null)}
        />
      )}
      {form?.kind === 'name' && (
        <NameForm
          name={name}
          onSave={async (next) => setWorkspace(await saveName(next))}
          onClose={() => {
            setForm(null)
            if (workspace.name === null) void attempt(async () => setWorkspace(await fetchWorkspace().then((w) => (w.name === null ? saveName('') : w))))
          }}
        />
      )}
      {touring && !form && page.name === 'overview' && (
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
