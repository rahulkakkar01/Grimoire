/** With this many words, a short pause is enough. Before that, wait to see if more is coming. */
const PLENTY = 40
const FEWEST = 8
const SHORT_WAIT = 4000
const LONG_WAIT = 12_000

interface Options {
  /** The note's text while its heading line is waiting to be filled, otherwise null. */
  read: () => string | null
  write: (text: string) => Promise<string>
  place: (heading: string) => void
  onError: (error: unknown) => void
}

export interface AutoHeading {
  edited: () => void
  close: () => void
}

/** Fills a new note's empty heading line from its text, at most once each time the note is open. */
export function createAutoHeading({ read, write, place, onError }: Options): AutoHeading {
  let timer: ReturnType<typeof setTimeout> | undefined
  let asked = false
  let closed = false

  const run = async () => {
    const text = read()
    if (text === null || asked) return
    asked = true
    try {
      const heading = await write(text)
      if (!closed) place(heading)
    } catch (error) {
      if (!closed) onError(error)
    }
  }

  return {
    edited: () => {
      clearTimeout(timer)
      if (asked || closed) return
      const words = read()?.split(/\s+/).filter(Boolean).length ?? 0
      if (words >= FEWEST) timer = setTimeout(run, words >= PLENTY ? SHORT_WAIT : LONG_WAIT)
    },
    close: () => {
      closed = true
      clearTimeout(timer)
    },
  }
}
