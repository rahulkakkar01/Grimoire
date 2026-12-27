import { useRef, useState } from 'react'
import { coloursOf, seedOf, Star } from './BookPages'
import { coverUrl, readingLabel, type Book } from './books'
import type { NoteMeta } from './library'

const OPEN_HEIGHT = 246

/** Book spines on one ledge. Pointing at a book turns it to show its cover, and clicking it opens its page. */
export function Shelf({ books, notes, onOpen }: { books: Book[]; notes: NoteMeta[]; onOpen: (id: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null)
  const current = books.find((b) => b.id === picked) ?? books[0]
  // On a touch screen the first tap only turns the book, so what was open before the tap matters.
  const openBefore = useRef<string | null>(null)
  const review = notes.filter((n) => n.book === current.id).reduce((sum, n) => sum + n.review, 0)
  return (
    <>
      <div className="shelf">
        <div className="shelf-row">
          {books.map((book) => {
            const seed = seedOf(book)
            const [colour, ink] = coloursOf(book)
            const isOpen = book.id === current.id
            const width = 52 + (seed % 8) * 4
            const height = 188 + ((seed >>> 4) % 9) * 6
            const turn = () => setPicked(book.id)
            return (
              <button
                key={book.id}
                type="button"
                className={isOpen ? 'book is-open' : 'book'}
                aria-label={book.author ? `${book.title} by ${book.author}` : book.title}
                style={{ width: isOpen ? width + 108 : width, height: isOpen ? OPEN_HEIGHT : height, background: colour, color: ink }}
                onPointerDown={() => (openBefore.current = current.id)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && turn()}
                onFocus={turn}
                onClick={(e) => (e.detail === 0 || openBefore.current === book.id ? onOpen(book.id) : turn())}
              >
                <span className="spine" style={{ width }}>
                  <span>{book.title}</span>
                </span>
                <span className="face" style={{ width: width + 108 }}>
                  {book.cover ? (
                    <img src={coverUrl(book)} alt="" />
                  ) : (
                    <>
                      <strong>{book.title}</strong>
                      <Star seed={seed} />
                      <span>{book.author}</span>
                    </>
                  )}
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="shelf-caption">
        <p>
          <strong>{current.title}</strong> {current.author && <span>by {current.author}</span>}{' '}
          {!current.ready && <span className="to-review-text">{readingLabel(current)}</span>}
          {review > 0 && <span className="to-review-text">{review} to review</span>}
        </p>
        <button type="button" className="text-link" onClick={() => onOpen(current.id)}>
          Open book
        </button>
      </div>
    </>
  )
}
