// Run with `npm test`. Needs Node 22.18 or newer, which reads TypeScript directly.
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { createNoteSaver } from '../src/noteSaver.ts'

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'text', text }] })
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status })
const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}
const pass = async (ms: number) => {
  mock.timers.tick(ms)
  await settle()
}

/** The same rules as server/notes.py, in memory. */
function setUp(text = 'Start') {
  const notes = new Map<string, any>([['a', { id: 'a', rev: 1, text, doc: doc(text) }]])
  const faults: ('offline' | 'lost answer')[] = []
  const sent: { id: string; text: string; keepalive: boolean }[] = []
  let gate: Promise<void> | null = null
  const store = {
    async save(id: string, { rev, ...content }: any, keepalive: boolean) {
      sent.push({ id, text: content.text, keepalive })
      if (gate) await gate
      const fault = faults.shift()
      if (fault === 'offline') throw httpError(0)
      const old = notes.get(id)
      if (!old && rev > 0) throw httpError(404)
      if (old && old.rev !== rev) throw httpError(409)
      notes.set(id, { id, ...content, rev: rev + 1 })
      if (fault === 'lost answer') throw httpError(0)
      return notes.get(id)
    },
    async load(id: string) {
      if (!notes.has(id)) throw httpError(404)
      return notes.get(id)
    },
  }
  const now = { text }
  const states: string[] = []
  const errors: unknown[] = []
  const moves: any[] = []
  const page = new EventTarget()
  const saver = createNoteSaver({
    note: { id: 'a', rev: 1 },
    store,
    page,
    read: () => ({ doc: doc(now.text), text: now.text }),
    onSaved: () => {},
    onMoved: (move) => moves.push(move),
    onState: (state, error) => {
      states.push(state)
      if (error) errors.push(error)
    },
  })
  return {
    notes, faults, sent, states, errors, moves, saver,
    type(text: string) {
      now.text = text
      saver.changed()
    },
    texts: () => [...notes.values()].map((n) => n.text),
    /** Hold every save until the returned function is called. */
    hold() {
      let release = () => {}
      gate = new Promise((resolve) => (release = resolve))
      return async () => {
        gate = null
        release()
        await settle()
      }
    },
    /** True if the browser would ask before closing. */
    closePage: () => !page.dispatchEvent(new Event('beforeunload', { cancelable: true })),
  }
}

beforeEach(() => {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout'] })
})

test('saves once typing pauses', async () => {
  const t = setUp()
  t.type('One')
  await pass(400)
  t.type('One two')
  await pass(400)
  assert.equal(t.sent.length, 0)
  await pass(100)
  assert.deepEqual(t.texts(), ['One two'])
  assert.equal(t.states.at(-1), 'saved')
})

test('changes made during a save are saved too', async () => {
  const t = setUp()
  const release = t.hold()
  t.type('One')
  const left = t.saver.flush()
  t.type('One two')
  await release()
  assert.equal(await left, true)
  assert.deepEqual(t.texts(), ['One two'])
})

test('a conflict makes exactly one copy, and typing continues there', async () => {
  const t = setUp()
  t.notes.set('a', { id: 'a', rev: 2, text: 'Theirs', doc: doc('Theirs') })
  for (const text of ['Mine', 'Mine b', 'Mine bc']) {
    t.type(text)
    await pass(500)
  }
  assert.deepEqual(t.texts(), ['Theirs', 'Mine bc'])
  assert.equal(t.moves.length, 1)
  assert.equal(t.moves[0].from, 'a')
  assert.equal(t.moves[0].reason, 'changed elsewhere')
})

test('a note deleted elsewhere is kept as a new one, and can be left', async () => {
  const t = setUp()
  t.notes.delete('a')
  t.type('Precious')
  assert.equal(await t.saver.flush(), true)
  assert.deepEqual(t.texts(), ['Precious'])
  assert.equal(t.moves[0].reason, 'deleted elsewhere')
})

test('a lost answer is not mistaken for a conflict', async () => {
  const t = setUp()
  t.faults.push('lost answer')
  t.type('One')
  await pass(500)
  t.type('One two')
  await pass(5000)
  assert.deepEqual(t.texts(), ['One two'])
  assert.equal(t.moves.length, 0)
})

test('a lost answer while making the copy does not make a second copy', async () => {
  const t = setUp()
  t.notes.set('a', { id: 'a', rev: 2, text: 'Theirs', doc: doc('Theirs') })
  t.type('Mine')
  const release = t.hold()
  const first = t.saver.flush()
  t.faults.push(undefined as never, 'lost answer')
  await release()
  assert.equal(await first, false)
  await pass(5000)
  assert.deepEqual(t.texts(), ['Theirs', 'Mine'])
  assert.equal(t.moves.length, 1)
})

test('keeps retrying while offline, but reports the error once', async () => {
  const t = setUp()
  t.faults.push('offline', 'offline')
  t.type('One')
  assert.equal(await t.saver.flush(), false)
  await pass(5000)
  assert.equal(t.states.at(-1), 'failed')
  assert.equal(t.errors.length, 1)
  await pass(5000)
  assert.equal(t.states.at(-1), 'saved')
  assert.deepEqual(t.texts(), ['One'])
})

test('text typed just before the editor closes is still saved', async () => {
  const t = setUp()
  const release = t.hold()
  t.type('One')
  void t.saver.flush()
  t.type('One two')
  t.saver.close()
  await release()
  assert.deepEqual(t.texts(), ['One two'])
})

test('closing the page sends the last words without asking', async () => {
  const t = setUp()
  t.type('Last words')
  assert.equal(t.closePage(), false)
  assert.deepEqual(t.sent.at(-1), { id: 'a', text: 'Last words', keepalive: true })
})

test('closing the page asks first when text could be lost', async () => {
  const big = setUp()
  big.type('x'.repeat(40_000)) // sent twice, as document and as text
  assert.equal(big.closePage(), true)

  const newer = setUp()
  const release = newer.hold()
  newer.type('One')
  void newer.saver.flush()
  newer.type('One two')
  assert.equal(newer.closePage(), true)
  await release()
  assert.equal(newer.closePage(), false)

  const offline = setUp()
  offline.faults.push('offline')
  offline.type('One')
  await offline.saver.flush()
  assert.equal(offline.closePage(), true)
})
