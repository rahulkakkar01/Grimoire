/** Decides which sentences get checked, and when. Each one is checked once, until it's edited or a recheck is asked for. */

const MAX_BATCH = 10
const MAX_CHARS = 2500 // the server accepts 3000
const GAP = 4000 // between requests, to stay inside free per-minute limits
const TRIES = 3

export interface Sentence {
  key: string
  text: string
  from: number
  to: number
  /** The cursor is somewhere else. */
  left: boolean
  /** It ends like a sentence and the cursor is right behind it, so a pause means it's done. */
  complete: boolean
}

export interface AutoCheckStatus {
  /** Sentences nobody has checked and that aren't queued. */
  unchecked: number
  /** Sentences still to go from "Check unchecked text" or a recheck. */
  asked: number
}

interface Options {
  /** Keys saved with the note. */
  checked: string[]
  /** Everything checkable in the note, in order. */
  sentences: () => Sentence[]
  /** Check these and show the results. Gives back which ones were dealt with; the rest are tried again. */
  check: (batch: Sentence[]) => Promise<boolean[]>
  isOn: () => boolean
  /** How long to wait after a sentence is finished, in milliseconds. */
  delay: () => number
  /** The set of checked sentences changed, so the note needs saving. */
  onChecked: () => void
  onStatus: (status: AutoCheckStatus) => void
  /** Only the first failure in a row. */
  onError: (error: unknown) => void
}

export type AutoCheck = ReturnType<typeof createAutoCheck>

export function createAutoCheck(options: Options) {
  const { sentences, check, isOn, delay, onChecked, onStatus, onError } = options
  const checked = new Set(options.checked)
  /** Text that was already there. It's only checked when asked. */
  const old = new Set<string>()
  const asked = new Set<string>()
  const alone = new Set<string>()
  const tries = new Map<string, number>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let closed = false
  let lastEdit = 0
  let failures = 0
  let blockedUntil = 0
  let lastStatus = ''

  const unchecked = () => sentences().filter((s) => !checked.has(s.key))
  const treatAsOld = () => unchecked().forEach((s) => old.add(s.key))

  const report = () => {
    if (closed) return
    const waiting = unchecked()
    const status = {
      unchecked: waiting.filter((s) => !asked.has(s.key) && (old.has(s.key) || !isOn())).length,
      asked: waiting.filter((s) => asked.has(s.key)).length,
    }
    const seen = JSON.stringify(status)
    if (seen !== lastStatus) onStatus(status)
    lastStatus = seen
  }

  const nextBatch = () => {
    const idle = Date.now() - lastEdit >= delay()
    const batch: Sentence[] = []
    const keys = new Set<string>()
    let size = 0
    for (const s of unchecked()) {
      const ready = asked.has(s.key) || (isOn() && !old.has(s.key) && (s.left || (s.complete && idle)))
      if (!ready || keys.has(s.key)) continue
      const single = alone.has(s.key)
      if (batch.length && (single || size + s.text.length > MAX_CHARS)) break
      batch.push(s)
      keys.add(s.key)
      size += s.text.length
      if (single || batch.length === MAX_BATCH) break
    }
    return batch
  }

  const giveUp = (key: string) => {
    asked.delete(key)
    old.add(key) // still offered by the button
    tries.delete(key)
  }

  const schedule = (wait: number) => {
    if (closed || running || timer !== undefined) return
    timer = setTimeout(run, Math.max(wait, blockedUntil - Date.now()))
  }

  const run = async () => {
    timer = undefined
    if (closed || running) return
    const batch = nextBatch()
    if (!batch.length) {
      // The sentence under the cursor is finished, but the pause isn't long enough yet.
      const waiting = isOn() && unchecked().some((s) => s.complete && !old.has(s.key))
      if (waiting) schedule(Math.max(50, lastEdit + delay() - Date.now()))
      return
    }
    running = true
    try {
      const done = await check(batch)
      failures = 0
      batch.forEach((s, i) => {
        if (done[i]) {
          checked.add(s.key)
          asked.delete(s.key)
          tries.delete(s.key)
          return
        }
        const count = (tries.get(s.key) ?? 0) + 1
        tries.set(s.key, count)
        if (count >= TRIES) giveUp(s.key)
      })
      if (done.some(Boolean)) onChecked()
      blockedUntil = Date.now() + GAP
    } catch (error) {
      const status = (error as { status?: number }).status
      if (status === 422 && batch.length > 1) {
        // The AI declined. Find out which sentence it was.
        batch.forEach((s) => alone.add(s.key))
        blockedUntil = Date.now() + GAP
      } else if (status === 422) {
        giveUp(batch[0].key)
        blockedUntil = Date.now() + GAP
      } else if (status === 409) {
        // The book is still being read. It has nothing to do with the limits, so look again soon.
        if (!failures++ && !closed) onError(error)
        blockedUntil = Date.now() + 10_000
      } else {
        if (!failures && !closed) onError(error)
        const wait = (status === 429 ? 60_000 : 30_000) * 2 ** failures++
        blockedUntil = Date.now() + Math.min(wait, 300_000)
      }
    } finally {
      running = false
      report()
      schedule(0)
    }
  }

  /** Start the wait once there's a finished sentence, so the ones written during it share the request. */
  const scheduleIfReady = () => {
    if (timer !== undefined || running) return
    const waiting = isOn() && unchecked().some((s) => (s.left || s.complete) && !old.has(s.key))
    if (waiting || asked.size) schedule(delay())
  }

  const ask = (keys: string[]) => {
    keys.forEach((key) => (asked.add(key), old.delete(key), tries.delete(key)))
    failures = 0
    blockedUntil = 0
    clearTimeout(timer)
    timer = undefined
    report()
    schedule(0)
    return keys.length
  }

  treatAsOld()
  report()

  return {
    /** The text changed. */
    edited() {
      lastEdit = Date.now()
      report()
      scheduleIfReady()
    },
    /** The cursor moved, which may have finished a sentence. */
    moved: scheduleIfReady,
    /** Checking was switched on or off. What's already written waits until it's asked for. */
    switched() {
      if (isOn()) treatAsOld()
      report()
    },
    /** These sentences were checked or dismissed by hand. */
    markChecked(keys: string[]) {
      if (keys.every((key) => checked.has(key))) return
      keys.forEach((key) => (checked.add(key), asked.delete(key)))
      onChecked()
      report()
    },
    /** Both give back how many sentences were queued. */
    checkRest: () => ask([...new Set(unchecked().map((s) => s.key))]),
    recheckAll() {
      checked.clear()
      return ask([...new Set(sentences().map((s) => s.key))])
    },
    /** Leave the rest of what was asked for. */
    stop() {
      ;[...asked].forEach(giveUp)
      report()
    },
    isAsked: (key: string) => asked.has(key),
    /** What to save with the note: only sentences that are still in it. */
    checkedKeys: () => [...new Set(sentences().map((s) => s.key))].filter((key) => checked.has(key)),
    close() {
      closed = true
      clearTimeout(timer)
    },
  }
}

// --- Finding sentences ---

/** A short fingerprint, so the note's file doesn't hold its text twice. */
export function keyOf(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (const char of text.replace(/\s+/g, ' ')) {
    const code = char.codePointAt(0)!
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' })
// A full stop after these doesn't end the sentence. "J. K. Rowling" is covered by the single capital.
const ABBREVIATION = /(?:^|[\s.("“‘])(?:Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|Gen|Col|Capt|Lt|Rev|Hon|vs|e\.g|i\.e|cf|approx|ca|c|No|Fig|Vol|pp?|ch|ed|\p{Lu})\.\s*$/u
const MAYBE_ABBREVIATION = /\s(?:etc|Inc|Ltd|Co|Corp|al|a\.m|p\.m)\.\s*$/

/**
 * Where each sentence starts and ends in some text. Scraps too short to hold a fact are left out.
 * The cursor has left a sentence once it's past `until`: without a full stop, writing may go on after a space.
 */
export function splitSentences(text: string): { start: number; end: number; until: number; ended: boolean }[] {
  const pieces: { start: number; end: number }[] = []
  let previous = ''
  for (const { segment, index } of segmenter.segment(text)) {
    // The standard rules don't split before a small letter, but quick notes often start sentences with one.
    let at = index
    for (const part of segment.split(/(?<=[.!?]["'”’)\]]*\s+)(?=\S)/)) {
      const joined = ABBREVIATION.test(previous) || (MAYBE_ABBREVIATION.test(previous) && /^\p{Ll}/u.test(part))
      if (joined && !previous.endsWith('\n')) pieces.at(-1)!.end = at + part.length
      else pieces.push({ start: at, end: at + part.length })
      at += part.length
      previous = part
    }
  }
  return pieces.flatMap(({ start, end }, i) => {
    const raw = text.slice(start, end)
    const trimmed = raw.trim()
    if (trimmed.length < 10 || !/\s/.test(trimmed)) return []
    const from = start + raw.indexOf(trimmed)
    const ended = /[.!?…。！？]["'”’)\]]*$/.test(trimmed) && !ABBREVIATION.test(trimmed)
    const until = ended ? from + trimmed.length : i + 1 < pieces.length ? end - 1 : text.length
    return [{ start: from, end: from + trimmed.length, until, ended }]
  })
}
