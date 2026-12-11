import { useRef, useState } from 'react'
import type { Box, Item } from '../lib/api'
import { list } from '../lib/data'
import { boxPublisher, boxWidth, cloth, spineWidth, surname } from '../lib/books'

export type Face = '3d' | 'front' | 'spine' | 'back'
const ANGLE: Record<Face, number> = { '3d': 32, front: 0, spine: 90, back: 180 }

interface SolidProps {
  height: number; width: number; thickness: number; color: string
  front: React.ReactNode; spine: React.ReactNode; back: React.ReactNode
  face?: Face; drag?: boolean; hoverFront?: boolean; label: string
}

/** A box with six sides drawn with CSS 3D transforms; the visitor can drag it to turn it around. */
function Solid({ height: h, width: w, thickness: t, color, front, spine, back, face = '3d', drag, hoverFront, label }: SolidProps) {
  const [turn, setTurn] = useState<{ face: Face; angle: number }>({ face, angle: ANGLE[face] })
  const [hover, setHover] = useState(false)
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ x: number; angle: number } | null>(null)
  const angle = turn.face === face ? turn.angle : ANGLE[face] // choosing another face resets the drag
  const shown = hoverFront && hover ? 8 : angle
  const side = (width: number, transform: string): React.CSSProperties => ({ position: 'absolute', top: 0, height: h, width, left: (w - width) / 2, transform, backfaceVisibility: 'hidden', overflow: 'hidden', background: color })
  return (
    <div role="img" aria-label={label} className={`flex justify-center ${drag ? 'cursor-grab touch-pan-y select-none active:cursor-grabbing' : ''}`} // the shadow goes here: a filter on the turning element would flatten the 3D
      style={{ perspective: 1400, paddingBlock: 14, filter: 'drop-shadow(0 18px 18px rgba(0,0,0,.45))' }}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onPointerDown={drag ? (e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX, angle }; setDragging(true) } : undefined}
      onPointerMove={drag ? (e) => { if (start.current) setTurn({ face, angle: start.current.angle + (e.clientX - start.current.x) * 0.6 }) } : undefined}
      onPointerUp={() => { start.current = null; setDragging(false) }}>
      <div style={{ position: 'relative', width: w, height: h, transformStyle: 'preserve-3d', transform: `rotateY(${shown}deg)`, transition: dragging ? 'none' : 'transform .45s ease' }}>
        <div style={side(w, `translateZ(${t / 2}px)`)}>{front}<span aria-hidden className="absolute inset-y-0 left-[5px] w-px bg-black/25" /></div>
        <div style={side(w, `rotateY(180deg) translateZ(${t / 2}px)`)}>{back}</div>
        <div style={side(t, `rotateY(-90deg) translateZ(${w / 2}px)`)}>{spine}</div>
        <div aria-hidden style={{ ...side(t - 3, `rotateY(90deg) translateZ(${w / 2 - 3}px)`), top: 3, height: h - 6, background: 'repeating-linear-gradient(90deg,#e9e0cc 0 1px,#cfc4aa 1px 2px)' }} />
        <div aria-hidden style={{ position: 'absolute', left: 0, width: w - 3, height: t - 3, top: (h - t + 3) / 2, transform: `rotateX(90deg) translateZ(${h / 2 - 3}px)`, background: '#d8ceb6', backfaceVisibility: 'hidden' }} />
      </div>
    </div>
  )
}

const photo = (src: string, fit: 'cover' | 'fill' = 'cover') => <img src={src} alt="" draggable={false} referrerPolicy="no-referrer" className="block size-full" style={{ objectFit: fit }} />

function Vertical({ title, sub, size }: { title: string; sub: string; size: number }) {
  return (
    <div className="flex size-full flex-col items-center justify-between py-3 text-[#f1eadb]">
      <span className="serif max-h-[68%] overflow-hidden whitespace-nowrap leading-none [writing-mode:vertical-rl] rotate-180" style={{ fontSize: size }}>{title}</span>
      <span className="mono max-h-[26%] overflow-hidden whitespace-nowrap uppercase opacity-75 [writing-mode:vertical-rl] rotate-180" style={{ fontSize: Math.max(7, size * 0.55) }}>{sub}</span>
    </div>
  )
}

function Typed({ top, title, foot, s }: { top: string; title: string; foot: [string, string]; s: number }) {
  return (
    <div className="grain flex size-full flex-col justify-between text-[#EFE7D6]" style={{ padding: 14 * s }}>
      <div className="mono uppercase" style={{ fontSize: 8 * s, letterSpacing: '.14em' }}>{top}</div>
      <div className="serif leading-[1.02]" style={{ fontSize: 18 * s }}>{title}</div>
      <div className="mono flex justify-between gap-2 uppercase" style={{ fontSize: 7 * s, letterSpacing: '.12em' }}><span className="truncate">{foot[0]}</span><span>{foot[1]}</span></div>
    </div>
  )
}

/** A book as an object: real photos where there are any, cloth and typography otherwise. */
export function Book3D({ item, height = 300, face, drag, hoverFront }: { item: Item; height?: number; face?: Face; drag?: boolean; hoverFront?: boolean }) {
  const [ratio, setRatio] = useState(0) // width / height of the spine photo
  const s = height / 300
  const title = String(item.data.title ?? '')
  const author = list(item.data.authors).join(', ')
  const thickness = Math.round(item.spine && ratio ? Math.min(0.3, Math.max(0.05, ratio)) * height : spineWidth(item) * s * 1.15)
  const publisher = String(item.data.publisher ?? '')
  const color = cloth(title)
  return (
    <Solid height={height} width={Math.round(height * 0.66)} thickness={thickness} color={color} face={face} drag={drag} hoverFront={hoverFront} label={`${title} — ${author}`}
      front={item.image ? photo(item.image.url) : <Typed s={s} top={author} title={title} foot={[publisher, item.data.year ? String(item.data.year) : '']} />}
      spine={item.spine
        ? <img src={item.spine} alt="" draggable={false} className="block size-full object-fill" onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
        : <Vertical title={title} sub={surname(item)} size={Math.min(16, thickness * 0.5)} />}
      back={item.back ? photo(item.back) : <Typed s={s} top={publisher} title="" foot={[author, '']} />} />
  )
}

/** A box seen as an object: its spine on the side and the front listing what is inside. */
export function Box3D({ box, books, height = 260, face, drag }: { box: Pick<Box, 'name' | 'publisher' | 'spine' | 'front' | 'back'>; books: Item[]; height?: number; face?: Face; drag?: boolean }) {
  const [ratio, setRatio] = useState(0)
  const s = height / 300
  const name = box.name || 'Novo box'
  const publisher = boxPublisher(box as Box, books)
  const thickness = Math.round(box.spine && ratio ? Math.min(0.7, Math.max(0.1, ratio)) * height : boxWidth(books) * s)
  const count = `box · ${books.length} ${books.length === 1 ? 'livro' : 'livros'}`
  return (
    <Solid height={height} width={Math.round(height * 0.68)} thickness={thickness} color={cloth(name)} face={face} drag={drag} label={`Box ${name}`}
      front={box.front ? photo(box.front) : (
        <div className="grain flex size-full flex-col justify-between text-[#EFE7D6]" style={{ padding: 16 * s }}>
          <div className="serif leading-[1.02]" style={{ fontSize: 28 * s }}>{name}</div>
          <ul className="space-y-1 border-t border-[#EFE7D6]/35 pt-2">
            {books.slice(0, 6).map((b) => <li key={b.id} className="serif truncate" style={{ fontSize: 14 * s }}>{b.data.title}</li>)}
          </ul>
          <div className="mono flex justify-between gap-2 uppercase" style={{ fontSize: 8 * s, letterSpacing: '.12em' }}><span className="truncate">{count}</span><span className="truncate">{publisher}</span></div>
        </div>
      )}
      spine={box.spine
        ? <img src={box.spine} alt="" draggable={false} className="block size-full object-fill" onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
        : <Vertical title={name} sub={publisher} size={Math.min(26, thickness * 0.3) * Math.max(1, s)} />}
      back={box.back ? photo(box.back) : <Typed s={s} top={publisher} title="" foot={[name, '']} />} />
  )
}

/** The box as it stands on the shelf: one wide spine. */
export function BoxSpine({ box, books, on, onClick, height = 306 }: { box: Box; books: Item[]; on?: boolean; onClick?: () => void; height?: number }) {
  const tip = `Box ${box.name} — ${books.length} livros`
  const reading = books.some((b) => b.data.reading === true)
  const allRead = books.length > 0 && books.every((b) => b.data.read === true)
  return (
    <div className="mx-1.5 flex flex-col items-center">
      <span className="mono mb-5 whitespace-nowrap text-[9px] uppercase tracking-[.14em] text-accent">— box · {books.length} —</span>
      <button type="button" className={`spine ${box.spine ? 'spine-photo' : ''} data-[on=true]:outline data-[on=true]:outline-2 data-[on=true]:outline-accent`} data-on={on} onClick={onClick} title={tip}
        style={box.spine ? undefined : { width: boxWidth(books), height, background: cloth(box.name) }}>
        {allRead && <i className="bd" aria-hidden />}
        {reading && <i className="bm" aria-hidden />}
        {box.spine ? <img src={box.spine} alt={tip} style={{ height }} /> : <>
          <span className="st" style={{ fontSize: 24, maxHeight: height - 90 }}>{box.name}</span>
          <span className="sa">{boxPublisher(box, books)}</span>
        </>}
      </button>
    </div>
  )
}
