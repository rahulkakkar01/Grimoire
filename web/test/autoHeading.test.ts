import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createAutoHeading } from '../src/autoHeading.ts'

const words = (n: number) => Array(n).fill('word').join(' ')
const settle = () => new Promise((done) => setImmediate(done))

function setup(t: TestContext, write = async (_: string) => 'A heading') {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const note = { text: '' as string | null, asked: 0, placed: [] as string[], errors: 0 }
  const heading = createAutoHeading({
    read: () => note.text,
    write: (text) => (note.asked++, write(text)),
    place: (text) => note.placed.push(text),
    onError: () => note.errors++,
  })
  const pause = async (ms: number) => (t.mock.timers.tick(ms), settle())
  return { note, heading, pause }
}

test('a heading is added once, after a pause', async (t) => {
  const { note, heading, pause } = setup(t)
  note.text = words(50)
  heading.edited()
  await pause(3000)
  heading.edited() // still typing
  await pause(3000)
  assert.equal(note.asked, 0)
  await pause(1000)
  assert.deepEqual(note.placed, ['A heading'])
  heading.edited()
  await pause(60_000)
  assert.equal(note.asked, 1)
})

test('short text waits longer, and a few words are left alone', async (t) => {
  const { note, heading, pause } = setup(t)
  note.text = words(5)
  heading.edited()
  await pause(60_000)
  assert.equal(note.asked, 0)
  note.text = words(10)
  heading.edited()
  await pause(5000)
  assert.equal(note.asked, 0)
  await pause(7000)
  assert.equal(note.asked, 1)
})

test('a heading typed meanwhile means nothing is sent', async (t) => {
  const { note, heading, pause } = setup(t)
  note.text = words(50)
  heading.edited()
  note.text = null
  await pause(4000)
  assert.equal(note.asked, 0)
})

test('nothing is placed after the note is closed', async (t) => {
  let answer = (_: string) => {}
  const { note, heading, pause } = setup(t, () => new Promise<string>((done) => (answer = done)))
  note.text = words(50)
  heading.edited()
  await pause(4000)
  heading.close()
  answer('Late')
  await settle()
  assert.deepEqual([note.asked, note.placed], [1, []])
})

test('a failure is reported once and not retried', async (t) => {
  const { note, heading, pause } = setup(t, async () => {
    throw new Error('No AI')
  })
  note.text = words(50)
  heading.edited()
  await pause(4000)
  heading.edited()
  await pause(60_000)
  assert.deepEqual([note.asked, note.errors], [1, 1])
})
