// Run with `npm test`. Needs Node 22.18 or newer, which reads TypeScript directly.
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { createAutoCheck, keyOf, splitSentences, type Sentence } from '../src/autoCheck.ts'

const split = (text: string) => splitSentences(text).map(({ start, end }) => text.slice(start, end))
const pass = async (ms: number) => {
  for (let i = 0; i < ms; i += 500) {
    mock.timers.tick(500)
    for (let j = 0; j < 20; j++) await Promise.resolve()
  }
}

const A = 'Paris is in France.'
const B = 'Rome is in Italy.'
const C = 'Oslo is in Norway.'

/** A note as plain text, with the cursor at the end unless told otherwise. */
function setUp(text: string, { on = true, checked = [] as string[] } = {}) {
  const now = { text, cursor: text.length, on }
  const sent: string[][] = []
  const faults: (number | 'skip')[] = []
  const errors: unknown[] = []
  let status = { unchecked: 0, asked: 0 }
  let saves = 0
  const sentences = (): Sentence[] =>
    splitSentences(now.text).map(({ start, end, until, ended }) => {
      const sentence = now.text.slice(start, end)
      return { key: keyOf(sentence), text: sentence, from: start, to: end, complete: ended && now.cursor === end, left: now.cursor < start || now.cursor > until }
    })
  const auto = createAutoCheck({
    checked,
    sentences,
    check: async (batch) => {
      sent.push(batch.map((s) => s.text))
      const fault = faults.shift()
      if (typeof fault === 'number') throw Object.assign(new Error(), { status: fault })
      return batch.map(() => fault !== 'skip')
    },
    isOn: () => now.on,
    delay: () => 3000,
    onChecked: () => saves++,
    onStatus: (next) => (status = next),
    onError: (error) => errors.push(error),
  })
  const write = (text: string, cursor = text.length) => {
    now.text = text
    now.cursor = cursor
    auto.edited()
  }
  return { auto, now, sent, faults, errors, write, status: () => status, saves: () => saves }
}

beforeEach(() => {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
})

test('splits sentences, also before small letters and after line breaks', () => {
  assert.deepEqual(split(`${A} ${B}`), [A, B])
  assert.deepEqual(split('paris is in france. then we went home. it was late'), [
    'paris is in france.',
    'then we went home.',
    'it was late',
  ])
  assert.deepEqual(split('It cost 3.5 million euros.\nThat was a lot'), ['It cost 3.5 million euros.', 'That was a lot'])
})

test('abbreviations and initials do not end a sentence', () => {
  for (const text of [
    'Dr. Smith met J. K. Rowling in the U.S. embassy.',
    'He likes fruit, e.g. apples and pears.',
    'They sell pens, paper etc. and more.',
  ])
    assert.deepEqual(split(text), [text])
})

test('scraps are left out', () => assert.deepEqual(split('Yes. No! Maybe. Hello there you.'), ['Hello there you.']))

test('each new sentence is sent once, and never again', async () => {
  const s = setUp('')
  s.write(`${A} `)
  await pass(5000)
  s.write(`${A} ${B} `)
  await pass(10000)
  s.write(`${A} ${B} ${C} `)
  await pass(30000)
  assert.deepEqual(s.sent, [[A], [B], [C]])
})

test('sentences finished close together share a request', async () => {
  const s = setUp('')
  s.write(`${A} `)
  await pass(1000)
  s.write(`${A} ${B} `)
  await pass(1000)
  s.write(`${A} ${B} Os`)
  await pass(20000)
  assert.deepEqual(s.sent, [[A, B]])
})

test('continuous typing does not hold checks back', async () => {
  const s = setUp('')
  let text = `${A} `
  for (let i = 0; i < 10; i++) {
    s.write((text += 'more '))
    await pass(500)
  }
  assert.deepEqual(s.sent, [[A]])
})

test('only the edited sentence is checked again, once the cursor leaves it', async () => {
  const s = setUp(`${A} ${B} ${C}`, { checked: [A, B, C].map(keyOf) })
  const edited = 'Rome is in Spain.'
  s.write(`${A} Rome is in Spai ${C}`, A.length + 16)
  await pass(20000)
  assert.deepEqual(s.sent, [])
  s.write(`${A} ${edited} ${C}`, A.length + 5)
  s.now.cursor = 0
  s.auto.moved()
  await pass(20000)
  assert.deepEqual(s.sent, [[edited]])
})

test('a finished sentence at the cursor is checked after the pause', async () => {
  const s = setUp('')
  s.write(A)
  await pass(2500)
  assert.equal(s.sent.length, 0)
  await pass(1500)
  assert.deepEqual(s.sent, [[A]])
})

test('old text waits for the button, and switching off and on sends nothing', async () => {
  const s = setUp(`${A} ${B} `)
  assert.deepEqual(s.status(), { unchecked: 2, asked: 0 })
  s.write(`${A} ${B} ${C} `)
  await pass(10000)
  assert.deepEqual(s.sent, [[C]])
  s.now.on = false
  s.auto.switched()
  s.now.on = true
  s.auto.switched()
  await pass(20000)
  assert.equal(s.sent.length, 1)
  s.auto.checkRest()
  await pass(10000)
  assert.deepEqual(s.sent, [[C], [A, B]])
  assert.deepEqual(s.status(), { unchecked: 0, asked: 0 })
})

test('checked sentences are remembered, and deleted ones are not saved', async () => {
  const s = setUp(`${A} ${B}`, { checked: [keyOf(A), keyOf(C)] })
  assert.deepEqual(s.auto.checkedKeys(), [keyOf(A)])
  assert.equal(s.status().unchecked, 1)
})

test('recheck sends everything again, even with auto-correct off', async () => {
  const s = setUp(`${A} ${B}`, { on: false, checked: [A, B].map(keyOf) })
  assert.equal(s.auto.recheckAll(), 2)
  await pass(5000)
  assert.deepEqual(s.sent, [[A, B]])
  assert.equal(s.saves(), 1)
})

test('a failed request is tried again by itself, with one message', async () => {
  const s = setUp('')
  s.faults.push(429, 429)
  s.write(`${A} `)
  await pass(4000)
  assert.equal(s.sent.length, 1)
  await pass(50000)
  assert.equal(s.sent.length, 1)
  await pass(15000)
  assert.equal(s.sent.length, 2)
  await pass(125000)
  assert.deepEqual(s.sent, [[A], [A], [A]])
  assert.equal(s.errors.length, 1)
})

test('a sentence the AI keeps skipping is given up on, but still offered', async () => {
  const s = setUp('')
  s.faults.push('skip', 'skip', 'skip')
  s.write(`${A} `)
  await pass(60000)
  assert.equal(s.sent.length, 3)
  assert.equal(s.status().unchecked, 1)
})

test('one declined sentence does not hold up the others', async () => {
  const s = setUp(`${A} ${B}`)
  s.faults.push(422, 422)
  s.auto.checkRest()
  await pass(30000)
  assert.deepEqual(s.sent, [[A, B], [A], [B]])
  assert.equal(s.status().unchecked, 1)
})

test('stop leaves the rest unchecked', async () => {
  const many = Array.from({ length: 25 }, (_, i) => `Fact number ${i} is here.`).join(' ')
  const s = setUp(many)
  s.auto.checkRest()
  await pass(1000)
  s.auto.stop()
  await pass(30000)
  assert.equal(s.sent.length, 1)
  assert.deepEqual(s.status(), { unchecked: 15, asked: 0 })
})
