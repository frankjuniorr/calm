import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Item } from '../lib/api'
import { Spine } from './ui'

type Box = { x: number; y: number; w: number; h: number } // fractions of the picture
const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 }
const MAX_SIDE = 2400 // the API shrinks further; this only keeps the upload small

/** Draws the file on a canvas, turned by `turns` quarter turns. */
async function load(file: File, turns: number) {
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

function Cropper({ file, busy, error, onCancel, onSave }: { file: File; busy: boolean; error?: string; onCancel: () => void; onSave: (b: Blob) => void }) {
  const [turns, setTurns] = useState(0)
  const [canvas, setCanvas] = useState<HTMLCanvasElement>()
  const [src, setSrc] = useState('')
  const [box, setBox] = useState(WHOLE)
  const [failed, setFailed] = useState(false)
  const start = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    let live = true
    load(file, turns).then((c) => { if (live) { setCanvas(c); setSrc(c.toDataURL('image/jpeg', 0.9)); setBox(WHOLE) } }, () => live && setFailed(true))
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
    setBox({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })
  }
  const save = () => {
    if (!canvas) return
    const b = box.w < 0.01 || box.h < 0.01 ? WHOLE : box // a click without dragging keeps everything
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(b.w * canvas.width))
    out.height = Math.max(1, Math.round(b.h * canvas.height))
    out.getContext('2d')!.drawImage(canvas, b.x * canvas.width, b.y * canvas.height, out.width, out.height, 0, 0, out.width, out.height)
    out.toBlob((blob) => blob && onSave(blob), 'image/jpeg', 0.9)
  }

  // portal: animated page blocks are transformed, which would trap a fixed overlay inside them
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col items-center gap-4 bg-black/85 p-4" role="dialog" aria-modal="true" aria-label="Recortar a lombada">
      <p className="meta">Arraste sobre a foto para marcar só a lombada, em pé.</p>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {failed ? <p className="text-[#e8907f]">Não consegui abrir essa imagem.</p> : src && (
          <div className="relative cursor-crosshair touch-none select-none overflow-hidden"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = at(e) }}
            onPointerMove={drag} onPointerUp={() => { start.current = null }}>
            <img src={src} alt="" draggable={false} className="block max-h-[calc(100vh-170px)] max-w-full" />
            <div aria-hidden className="pointer-events-none absolute border border-white shadow-[0_0_0_2000px_rgba(0,0,0,.6)]"
              style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />
          </div>
        )}
      </div>
      {error && <p className="text-[12px] text-[#e8907f]">{error}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button className="btn" onClick={() => setTurns((turns + 1) % 4)}>Girar</button>
        <button className="btn" onClick={() => setBox(WHOLE)}>Foto inteira</button>
        <button className="btn" onClick={onCancel}>Cancelar</button>
        <button className="btn btn-ink" onClick={save} disabled={busy || !canvas}>{busy ? 'Enviando…' : 'Salvar lombada'}</button>
      </div>
    </div>,
    document.body,
  )
}

/** Book page block: the spine as it shows on the shelf, with upload (crop) and removal. */
export default function SpinePhoto({ item }: { item: Item }) {
  const qc = useQueryClient()
  const ref = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const refresh = () => { for (const k of [['item', 'book', item.id], ['items', 'book']]) qc.invalidateQueries({ queryKey: k }) }
  const up = useMutation({ mutationFn: (b: Blob) => api.uploadSpine(item.id, b), onSuccess: () => { setFile(undefined); refresh() } })
  const rm = useMutation({ mutationFn: () => api.removeSpine(item.id), onSuccess: refresh })
  return (
    <div className="mt-8 border-t border-line pt-4">
      <div className="label mb-4 text-[10px]">Lombada na estante</div>
      <div className="flex items-end gap-5">
        <Spine item={item} compact />
        <p className="meta leading-relaxed">
          {item.spine ? 'Foto real da lombada. ' : 'Lombada desenhada pelo CALM. '}
          <button className="underline hover:text-ink" onClick={() => ref.current?.click()}>{item.spine ? 'Trocar foto' : 'Enviar foto da lombada'}</button>
          {item.spine && <> · <button className="underline hover:text-ink" onClick={() => rm.mutate()} disabled={rm.isPending}>Remover</button></>}
        </p>
      </div>
      {rm.error && <p className="mt-2 text-[12px] text-[#e8907f]">{rm.error.message}</p>}
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { setFile(e.target.files?.[0]); up.reset(); e.target.value = '' }} />
      {file && <Cropper file={file} busy={up.isPending} error={up.error?.message} onCancel={() => setFile(undefined)} onSave={(b) => up.mutate(b)} />}
    </div>
  )
}
