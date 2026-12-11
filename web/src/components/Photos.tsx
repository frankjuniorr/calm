import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Area = { x: number; y: number; w: number; h: number } // fractions of the picture
const WHOLE: Area = { x: 0, y: 0, w: 1, h: 1 }
const MAX_SIDE = 2400 // the API shrinks further; this only keeps the upload small

/** Draws the file on a canvas, turned by `turns` quarter turns. */
async function load(file: Blob, turns: number) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * k)
  const h = Math.round(bmp.height * k)
  const c = document.createElement('canvas')
  c.width = turns % 2 ? h : w
  c.height = turns % 2 ? w : h
  const g = c.getContext('2d')!
  g.translate(c.width / 2, c.height / 2)
  g.rotate((turns * Math.PI) / 2)
  g.drawImage(bmp, -w / 2, -h / 2, w, h)
  bmp.close()
  return c
}

export function Cropper({ file, title, busy, error, onCancel, onSave }: { file: Blob; title: string; busy?: boolean; error?: string; onCancel: () => void; onSave: (b: Blob) => void }) {
  const [turns, setTurns] = useState(0)
  const [canvas, setCanvas] = useState<HTMLCanvasElement>()
  const [src, setSrc] = useState('')
  const [area, setArea] = useState(WHOLE)
  const [failed, setFailed] = useState(false)
  const start = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    let live = true
    load(file, turns).then((c) => { if (live) { setCanvas(c); setSrc(c.toDataURL('image/jpeg', 0.9)); setArea(WHOLE) } }, () => live && setFailed(true))
    return () => { live = false }
  }, [file, turns])

  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  const drag = (e: React.PointerEvent) => {
    const a = start.current
    if (!a) return
    const b = at(e)
    setArea({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })
  }
  const save = () => {
    if (!canvas) return
    const b = area.w < 0.01 || area.h < 0.01 ? WHOLE : area // a click without dragging keeps everything
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(b.w * canvas.width))
    out.height = Math.max(1, Math.round(b.h * canvas.height))
    out.getContext('2d')!.drawImage(canvas, b.x * canvas.width, b.y * canvas.height, out.width, out.height, 0, 0, out.width, out.height)
    out.toBlob((blob) => blob && onSave(blob), 'image/jpeg', 0.9)
  }

  // portal: animated page blocks are transformed, which would trap a fixed overlay inside them
  return createPortal(
    <div className="fixed inset-0 z-[80] flex flex-col items-center gap-4 bg-black/90 p-4" role="dialog" aria-modal="true" aria-label={`Recortar: ${title}`}
      onMouseDown={(e) => e.stopPropagation()}>
      <p className="meta">{title}: arraste sobre a foto para marcar só essa parte, em pé.</p>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {failed ? <p className="text-[#e8907f]">Não consegui abrir essa imagem.</p> : src && (
          <div className="relative cursor-crosshair touch-none select-none overflow-hidden"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = at(e) }}
            onPointerMove={drag} onPointerUp={() => { start.current = null }}>
            <img src={src} alt="" draggable={false} className="block max-h-[calc(100vh-170px)] max-w-full" />
            <div aria-hidden className="pointer-events-none absolute border border-white shadow-[0_0_0_2000px_rgba(0,0,0,.6)]"
              style={{ left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.w * 100}%`, height: `${area.h * 100}%` }} />
          </div>
        )}
      </div>
      {error && <p className="text-[12px] text-[#e8907f]">{error}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className="btn" onClick={() => setTurns((turns + 1) % 4)}>Girar</button>
        <button type="button" className="btn" onClick={() => setArea(WHOLE)}>Foto inteira</button>
        <button type="button" className="btn" onClick={onCancel}>Cancelar</button>
        <button type="button" className="btn btn-ink" onClick={save} disabled={busy || !canvas}>{busy ? 'Enviando…' : 'Usar este recorte'}</button>
      </div>
    </div>,
    document.body,
  )
}

/** Object URL of a blob that has not been sent yet. */
export function useBlobUrl(blob?: Blob) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : ''), [blob])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return url
}

/** One picture of a book or box: thumbnail, state, send (with crop) and remove. */
export function PhotoRow({ label, url, empty = 'sem foto', busy, error, onPick, onRemove, pending, droppedFile, onDropDone }: {
  label: string; url?: string; empty?: string; busy?: boolean; error?: string
  onPick: (b: Blob) => Promise<unknown> | void; onRemove?: () => void
  /** picture chosen but not saved yet */
  pending?: Blob
  /** file dropped on the parent, waiting to be cropped here */
  droppedFile?: File; onDropDone?: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [chosen, setChosen] = useState<File>()
  const [failure, setFailure] = useState('')
  const [size, setSize] = useState('')
  const preview = useBlobUrl(pending)
  // the url may be text typed in the cover field: markup characters never reach the page
  const src = (preview || url)?.replace(/[<>"]/g, encodeURIComponent)
  const file = chosen ?? droppedFile
  const done = () => { setChosen(undefined); onDropDone?.() }
  const save = async (b: Blob) => {
    setFailure('')
    try { await onPick(b); done() } catch (e) { setFailure((e as Error).message) }
  }
  return (
    <div className="flex items-center gap-3 border-b border-line py-3"
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setChosen(e.dataTransfer.files[0]) }}>
      <div className="grid h-14 w-11 shrink-0 place-items-center overflow-hidden border border-dashed border-line bg-surface-2">
        {src ? <img src={src} alt="" referrerPolicy="no-referrer" className="max-h-full max-w-full object-contain" onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)} />
          : <span className="meta">+</span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px]">{label}</div>
        <div className="meta">{src ? `foto · ${size}` : empty}</div>
        {(error || failure) && <div className="text-[11px] text-[#e8907f]">{error || failure}</div>}
      </div>
      <button type="button" className="link" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Enviando…' : src ? 'Trocar' : 'Enviar'}</button>
      {src && onRemove && <button type="button" className="mono text-[11px] text-muted hover:text-ink" onClick={onRemove}>Remover</button>}
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { setFailure(''); setChosen(e.target.files?.[0]); e.target.value = '' }} />
      {file && <Cropper file={file} title={label} busy={busy} error={error || failure} onCancel={done} onSave={(b) => void save(b)} />}
    </div>
  )
}
