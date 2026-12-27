import { useEffect, useId, useRef } from 'react'
import { draw, type PixelScene } from './pixelArt'
import type { Settings } from './settings'

type Theme = Settings['theme']
type Art = Settings['art']

export const THEMES: { id: Theme; name: string; dot: string }[] = [
  { id: 'charcoal', name: 'Neutral charcoal', dot: '#4a4d53' },
  { id: 'plum', name: 'Dark plum', dot: '#6b4070' },
  { id: 'espresso', name: 'Warm espresso', dot: '#6e4e38' },
  { id: 'teal', name: 'Deep teal', dot: '#1f6473' },
  { id: 'soft', name: 'Soft white', dot: '#f6f7f9' },
]

export const PIXEL_ART: { id: PixelScene; name: string }[] = [
  { id: 'hills', name: 'Moonlit hills' },
  { id: 'ship', name: 'Ship in the ice' },
  { id: 'cabin', name: 'Cabin by the pond' },
  { id: 'nook', name: 'Reading nook' },
  { id: 'clouds', name: 'Drifting clouds' },
]

export const ILLUSTRATIONS: { id: Exclude<Art, PixelScene | 'none'>; name: string }[] = [
  { id: 'arctic', name: 'Arctic night' },
  { id: 'pond', name: 'Pond at dusk' },
  { id: 'library', name: 'Library at night' },
  { id: 'stars', name: 'Star map' },
  { id: 'paper', name: 'Paper-cut shapes' },
]

/** The picture behind everything, or a small one of it. Fills its parent. */
export function Backdrop({ art, theme, thumb = false }: { art: Art; theme: Theme; thumb?: boolean }) {
  const scene = PIXEL_ART.find((p) => p.id === art)
  return (
    <div className={`backdrop art-${art}${thumb ? ' is-thumb' : ''}`} aria-hidden="true">
      {scene && <PixelCanvas scene={scene.id} theme={theme} thumb={thumb} />}
      {art === 'arctic' && <Arctic />}
      {art === 'pond' && <Pond />}
      {art === 'library' && <LibraryShelves thumb={thumb} />}
      {art === 'stars' && <StarMap />}
      {art === 'paper' && <Paper />}
    </div>
  )
}

function PixelCanvas({ scene, theme, thumb }: { scene: PixelScene; theme: Theme; thumb: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    const parent = element.parentElement!
    const paint = () => {
      const { clientWidth: width, clientHeight: height } = parent
      if (!width || !height) return
      const cell = thumb ? Math.max(width / 160, height / 100) : width < 700 ? 4 : 6
      element.width = Math.ceil(width / cell)
      element.height = Math.ceil(height / cell)
      element.style.width = `${element.width * cell}px`
      element.style.height = `${element.height * cell}px`
      draw(element.getContext('2d')!, element.width, element.height, scene, theme, thumb)
    }
    const observer = new ResizeObserver(paint) // also calls paint once at the start
    observer.observe(parent)
    return () => observer.disconnect()
  }, [scene, theme, thumb])
  return <canvas ref={canvas} />
}

const STARS = Array.from({ length: 46 }, (_, i) => ({ x: (i * 73) % 320, y: (i * 41) % 118, r: i % 5 ? 0.6 : 1.1 }))

const Sky = () => (
  <svg className="art-sky" viewBox="0 0 320 120" preserveAspectRatio="xMidYMin slice" fill="var(--c9)">
    {STARS.map(({ x, y, r }) => (
      <circle key={x} cx={x} cy={y} r={r} />
    ))}
  </svg>
)

const Arctic = () => (
  <>
    <Sky />
    <div className="art-moon" />
    <svg className="art-land" viewBox="0 0 320 110" preserveAspectRatio="xMidYMax slice">
      <path d="M0 52 44 12l22 20 34-26 40 38 26-20 40 34 30-42 34 30 50-20v90H0z" fill="var(--c3)" />
      <path d="M0 66 52 38l30 22 46-32 34 34 60-26 40 26 58-20v80H0z" fill="var(--c4)" />
      <path d="M0 88 70 72l60 14 70-18 60 16 60-10v42H0z" fill="var(--c5)" />
    </svg>
  </>
)

const Pond = () => (
  <svg className="art-land" viewBox="0 0 320 110" preserveAspectRatio="xMidYMax slice">
    <path d="M0 0h320v60H0z" fill="var(--c2)" />
    <path d="M0 26h320v40H0z" fill="var(--c3)" />
    <circle cx="222" cy="44" r="20" fill="var(--c8)" />
    <path d="M0 46 60 16l50 24 54-34 60 42 50-20 46 18v26H0z" fill="var(--c4)" />
    <path d="M0 62h320v48H0z" fill="var(--c5)" />
    <path d="M196 71h52M204 80h36M190 90h62M208 100h28" stroke="var(--c8)" strokeWidth="2.5" strokeLinecap="round" />
    <path d="M250 110V84c5-14 9-14 14 0l8-34 9 30 8-24 11 44 6-16 14 26z" fill="var(--c6)" />
  </svg>
)

const WIDTHS = [7, 12, 9, 14, 11, 8, 13, 10]

/** Four shelves of books that repeat in every direction. */
const SHELVES = [0, 1, 2, 3].flatMap((row) => {
  const books: { x: number; y: number; width: number; height: number; colour: number }[] = []
  for (let x = 0, i = 0; x < 319; i++) {
    const width = Math.min(WIDTHS[(i + row * 3) % 8], 319 - x)
    const top = 5 + ((9 - row + i * 3) % 10)
    books.push({ x, y: row * 52 + top, width, height: 48 - top, colour: (i + row * 3) % 6 })
    x += width + 1
  }
  return books
})

function LibraryShelves({ thumb }: { thumb: boolean }) {
  const id = useId()
  return (
    <svg className="art-whole">
      <defs>
        <pattern id={id} width="320" height="208" patternUnits="userSpaceOnUse" patternTransform={thumb ? 'scale(0.7)' : 'scale(2)'}>
          {SHELVES.map(({ x, y, width, height, colour }) => (
            <rect key={`${x} ${y}`} x={x} y={y} width={width} height={height} fill={`var(--b${colour})`} />
          ))}
          {[48, 100, 152, 204].map((y) => (
            <rect key={y} y={y} width="320" height="4" fill="var(--c2)" />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}

const BRIGHT = [
  [142, 68, 2], [174, 50, 1.6], [204, 72, 2.4], [238, 62, 1.6], [252, 96, 2],
  [150, 164, 1.8], [190, 178, 2.4], [230, 158, 1.6], [264, 174, 2],
]

const StarMap = () => (
  <>
    <Sky />
    <svg className="art-whole" viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice">
      <g fill="none" stroke="var(--c3)" strokeWidth="0.6">
        <circle cx="190" cy="110" r="40" opacity="0.7" />
        <circle cx="190" cy="110" r="72" opacity="0.5" />
        <circle cx="190" cy="110" r="108" opacity="0.4" />
        <circle cx="190" cy="110" r="150" opacity="0.3" />
        <path d="M0 110h320M190 0v200M90 10l200 200M290 10 90 210" opacity="0.3" />
        <path d="M142 68 174 50l30 22 34-10 14 34M150 164l40 14 40-20 34 16" />
      </g>
      <g fill="var(--c8)">
        {BRIGHT.map(([x, y, r]) => (
          <circle key={x} cx={x} cy={y} r={r} />
        ))}
      </g>
    </svg>
  </>
)

const Paper = () => (
  <svg className="art-whole" viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice">
    <path d="M0 0h200L60 130 0 110z" fill="var(--c2)" />
    <path d="M0 200V130l130-50 70 120z" fill="var(--c3)" />
    <path d="M200 200 130 80l190-60v180z" fill="var(--c4)" />
    <path d="M250 0 170 110h60L150 200" fill="none" stroke="var(--c5)" strokeWidth="12" />
  </svg>
)
