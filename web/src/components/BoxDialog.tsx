import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { GripVertical, Loader2, X } from 'lucide-react'
import { boxes, type Box, type BoxInput, type BoxSide, type Collection, type Item } from '../lib/api'
import { first, list, useAll } from '../lib/data'
import { STATUSES, booksIn, cloth, pagesOf, readIn, refreshBooks, statusOf, useBoxes } from '../lib/books'
import { Box3D, BoxSpine } from './Book3D'
import { PhotoRow, useBlobUrl } from './Photos'
import MultiSelect from './MultiSelect'
import Select from './Select'
import ItemDialog from './ItemDialog'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const KINDS: [Box['kind'], string][] = [['box', 'Box'], ['colecao', 'Coleção'], ['estojo', 'Estojo']]

/** Moves an element of a list (drag and drop, or the arrow keys on the handle). */
export function move<T>(arr: T[], from: number, to: number): T[] {
  if (from === to || to < 0 || to >= arr.length) return arr
  const out = [...arr]
  out.splice(to, 0, ...out.splice(from, 1))
  return out
}

export function useReorder<T>(arr: T[], onChange: (next: T[]) => void) {
  const [from, setFrom] = useState<number | null>(null)
  return {
    row: (i: number) => ({
      onDragOver: (e: React.DragEvent) => e.preventDefault(),
      onDrop: (e: React.DragEvent) => { e.preventDefault(); if (from !== null) onChange(move(arr, from, i)); setFrom(null) },
    }),
    handle: (i: number) => (
      <button type="button" draggable aria-label="Reordenar (arraste ou use as setas)" title="Arraste ou use ↑ ↓" className="cursor-grab text-faint hover:text-ink"
        onDragStart={() => setFrom(i)} onDragEnd={() => setFrom(null)}
        onKeyDown={(e) => { const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1; if (to >= 0) { e.preventDefault(); onChange(move(arr, i, to)) } }}>
        <GripVertical size={15} />
      </button>
    ),
  }
}

/** Search of books of the archive to put in a box. */
export function BookPicker({ items, chosen, onPick, onCreate }: { items: Item[]; chosen: string[]; onPick: (id: string) => void; onCreate: (title: string) => void }) {
  const [q, setQ] = useState('')
  const found = q.trim()
    ? items.filter((b) => norm(`${b.data.title} ${list(b.data.authors).join(' ')}`).includes(norm(q.trim()))).slice(0, 6)
    : []
  return (
    <div>
      <input className="input" placeholder="Buscar no acervo por título ou autor…" value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const f = found.find((b) => !chosen.includes(b.id)); if (f) { onPick(f.id); setQ('') } } }} />
      {q.trim() && (
        <ul className="mt-2 border border-line">
          {found.map((b) => (
            <li key={b.id}>
              <button type="button" disabled={chosen.includes(b.id)} onClick={() => onPick(b.id)} className="menu-item border-b border-line text-sm">
                <span className="min-w-0 truncate"><span className="serif text-[16px]">{b.data.title}</span> <span className="meta">{first(b.data.authors)}{b.data.box ? ` · no box ${b.data.box}` : ''}</span></span>
                <span className="mono shrink-0 text-[10px] uppercase text-accent">{chosen.includes(b.id) ? 'Vinculado' : '+ Vincular'}</span>
              </button>
            </li>
          ))}
          <li><button type="button" onClick={() => { onCreate(q.trim()); setQ('') }} className="menu-item text-sm text-accent">+ Cadastrar “{q.trim()}” como livro novo, já neste box</button></li>
        </ul>
      )}
    </div>
  )
}

const EMPTY: BoxInput = { name: '', kind: 'box', publisher: '', year: 0, authors: [], notes: '' }
const SIDES: [BoxSide, string, string][] = [['spine', 'Lombada do box', 'sem foto'], ['front', 'Frente do box', 'gerada pelo CALM'], ['back', 'Verso · opcional', 'sem foto']]

export default function BoxDialog({ schema, box, onClose }: { schema: Collection; box?: Box; onClose: (saved?: Box, message?: string) => void }) {
  const qc = useQueryClient()
  const { data: all } = useAll('book')
  const { data: registered } = useBoxes()
  const items = all?.items ?? []
  const [id, setId] = useState(box?.id)
  const [form, setForm] = useState<BoxInput>(box ?? EMPTY)
  const [ids, setIds] = useState<string[] | null>(null) // null: still as saved
  const [pending, setPending] = useState<Partial<Record<BoxSide, Blob>>>({})
  const [newBook, setNewBook] = useState<string | null>(null) // title of a book being registered from here
  const [again, setAgain] = useState(false)
  const [err, setErr] = useState('')
  const current = registered?.find((b) => b.id === id)
  const chosenIds = ids ?? (id && box ? booksIn(items, box.name).map((b) => b.id) : [])
  const chosen = chosenIds.map((x) => items.find((b) => b.id === x)).filter((b): b is Item => !!b)
  const reorder = useReorder(chosenIds, setIds)
  const field = (key: string) => schema.fields.find((f) => f.key === key)
  const set = <K extends keyof BoxInput>(k: K, v: BoxInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  const spineUrl = useBlobUrl(pending.spine) || current?.spine
  const frontUrl = useBlobUrl(pending.front) || current?.front
  const preview = { ...form, spine: spineUrl, front: frontUrl, back: current?.back }
  const authors = form.authors.length ? form.authors : [...new Set(chosen.flatMap((b) => list(b.data.authors)))]
  const tags = [...new Set(chosen.flatMap((b) => list(b.data.tags)))]

  useEffect(() => {
    if (newBook !== null) return // the book dialog on top handles Escape
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose, newBook])

  /** Saves the box, its books and the pictures chosen before it existed. */
  const persist = async () => {
    const saved = await boxes.save(id, form)
    setId(saved.id)
    await boxes.setBooks(saved.id, chosenIds)
    for (const [side] of SIDES) {
      const blob = pending[side]
      if (blob) await boxes.upload(saved.id, side, blob)
    }
    setPending({})
    return saved
  }
  const save = useMutation({
    mutationFn: persist,
    onSuccess: (saved) => {
      refreshBooks(qc)
      if (again) { setId(undefined); setForm(EMPTY); setIds([]); setErr(''); return }
      onClose(saved, `Box “${saved.name}” salvo.`)
    },
    onError: (e: Error) => setErr(e.message),
  })
  // a new book needs the box to exist: save what we have first
  const register = async (title: string) => {
    setErr('')
    if (!form.name.trim()) return setErr('Dê um nome ao box antes de cadastrar um livro nele.')
    try {
      await persist()
      refreshBooks(qc)
      setIds(null)
      setNewBook(title)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  // after registering, the box (saved above) holds the new book: read it back from the archive
  const closeBook = () => {
    setNewBook(null)
    setIds(booksIn(qc.getQueryData<{ items: Item[] }>(['items', 'book', 'all'])?.items ?? items, form.name.trim()).map((b) => b.id))
    void qc.refetchQueries({ queryKey: ['items', 'book', 'all'] }).then(() =>
      setIds(booksIn(qc.getQueryData<{ items: Item[] }>(['items', 'book', 'all'])?.items ?? [], form.name.trim()).map((b) => b.id)))
  }

  const section = (n: string, title: string, aside?: string) => (
    <div className="mb-4 flex items-center gap-3">
      <span className="mono text-[11px] text-accent">{n}</span><span className="serif text-[24px] leading-none">{title}</span>
      <span className="h-px flex-1 bg-line" />{aside && <span className="meta">{aside}</span>}
    </div>
  )

  return createPortal(
    <>
      <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div role="dialog" aria-modal data-collection="book" className="rise relative mx-auto my-8 w-full max-w-[1100px] border border-line bg-surface text-ink shadow-[0_40px_80px_-20px_rgba(0,0,0,.9)]">
          <div className="flex items-start justify-between gap-6 border-b border-line px-6 pb-5 pt-6 md:px-8">
            <div className="min-w-0">
              <div className="eyebrow">Livros · {box ? 'Editar box' : 'Novo registro'}</div>
              <h2 className="serif mt-2 truncate text-[40px] leading-none">{box ? form.name : 'Novo box'}</h2>
            </div>
            <button type="button" aria-label="Fechar" className="grid size-11 shrink-0 place-items-center border border-line text-muted hover:border-ink hover:text-ink" onClick={() => onClose()}><X size={16} /></button>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <div className="grid md:grid-cols-[320px_minmax(0,1fr)]">
              <div className="border-b border-line p-6 md:border-b-0 md:border-r md:p-8">
                <div className="grid place-items-center bg-surface-2 py-6"><Box3D box={preview} books={chosen} height={240} drag /></div>
                <div className="label mb-1 mt-6 text-[10px]">Imagens do box</div>
                {SIDES.map(([side, label, empty]) => (
                  <PhotoRow key={side} label={label} empty={empty} url={current?.[side]} pending={pending[side]}
                    onPick={async (blob) => {
                      if (!id) return setPending((p) => ({ ...p, [side]: blob }))
                      await boxes.upload(id, side, blob)
                      await qc.invalidateQueries({ queryKey: ['boxes'] })
                    }}
                    onRemove={() => {
                      if (pending[side]) return setPending((p) => ({ ...p, [side]: undefined }))
                      if (id) void boxes.removeImage(id, side).then(() => qc.invalidateQueries({ queryKey: ['boxes'] }), (e: Error) => setErr(e.message))
                    }} />
                ))}
                <p className="meta mt-3 leading-relaxed">Na estante, o box aparece pela foto da lombada. Na galeria, como um objeto com frente e lateral.</p>
              </div>

              <div className="space-y-9 p-6 md:p-8">
                <fieldset className="min-w-0">
                  {section('01', 'O box')}
                  <div className="grid gap-x-6 gap-y-5 sm:grid-cols-6">
                    <label className="sm:col-span-6"><span className="label mb-1.5 block text-[10px]">Nome do box</span>
                      <input className="input" required autoFocus value={form.name} onChange={(e) => set('name', e.target.value)} /></label>
                    <div className="sm:col-span-3"><span className="label mb-1.5 block text-[10px]">Editora</span>
                      <Select creatable options={field('publisher')?.options ?? []} value={form.publisher} onChange={(v) => set('publisher', v)} /></div>
                    <label className="sm:col-span-3"><span className="label mb-1.5 block text-[10px]">Ano do box</span>
                      <input type="number" className="input" value={form.year || ''} onChange={(e) => set('year', Number(e.target.value) || 0)} /></label>
                    <div className="sm:col-span-3"><span className="label mb-1.5 block text-[10px]">Autoria</span>
                      <MultiSelect creatable options={field('authors')?.options ?? []} value={form.authors} onChange={(v) => set('authors', v)} placeholder={authors.join(', ') || 'Selecionar…'} /></div>
                    <div className="sm:col-span-3"><span className="label mb-1.5 block text-[10px]">Tipo</span>
                      <div className="flex border border-line">
                        {KINDS.map(([v, l]) => <button key={v} type="button" onClick={() => set('kind', v)} className={`min-h-10 flex-1 border-r border-line text-[13px] last:border-r-0 ${form.kind === v ? 'bg-accent font-medium text-on-accent' : 'hover:bg-surface-2'}`}>{l}</button>)}
                      </div></div>
                  </div>
                </fieldset>

                <fieldset className="min-w-0">
                  {section('02', 'Livros dentro', `${chosen.length} vinculados · ordem do box`)}
                  <ol>
                    {chosen.map((b, i) => (
                      <li key={b.id} {...reorder.row(i)} className="flex items-center gap-3 border-b border-line py-2.5">
                        {reorder.handle(i)}
                        <span className="mono w-5 text-[11px] text-faint">{String(i + 1).padStart(2, '0')}</span>
                        <span aria-hidden className="h-7 w-2" style={{ background: cloth(b.data.title) }} />
                        <span className="min-w-0 flex-1"><span className="serif block truncate text-[17px] leading-tight">{b.data.title}</span><span className="meta">{[first(b.data.authors), b.data.pages && `${b.data.pages} p.`].filter(Boolean).join(' · ')}</span></span>
                        <span className="mono text-[10px] uppercase text-muted">{STATUSES.find(([s]) => s === statusOf(b))![1]}</span>
                        <button type="button" aria-label={`Tirar ${b.data.title} do box`} className="text-muted hover:text-ink" onClick={() => setIds(chosenIds.filter((x) => x !== b.id))}><X size={14} /></button>
                      </li>
                    ))}
                  </ol>
                  <div className="mt-4"><BookPicker items={items} chosen={chosenIds} onPick={(x) => setIds([...chosenIds, x])} onCreate={(t) => void register(t)} /></div>
                  <p className="meta mt-3">Os livros que você já tem viram parte do box sem perder leitura e notas. Os que faltam são criados aqui mesmo.</p>
                </fieldset>

                <fieldset className="min-w-0">
                  {section('03', 'Notas')}
                  <textarea className="input min-h-24 text-[13px]" placeholder="Edição especial, brindes, estado do estojo…" value={form.notes} onChange={(e) => set('notes', e.target.value)} />
                </fieldset>
                {chosen.length > 0 && <div className="flex items-end overflow-x-auto"><BoxSpine box={{ ...preview, id: '', created_at: '' }} books={chosen} height={180} /><span className="meta mb-2 ml-3">como fica na estante</span></div>}
                {err && <p className="border border-[#e8907f]/40 px-4 py-3 text-[13px] text-[#e8907f]">{err}</p>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-line px-6 py-5 md:px-8">
              <div className="mono flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
                <span className="text-faint">AUTOMÁTICO</span><span>{chosen.length} livros · {pagesOf(chosen)} páginas</span>
                <span>Leitura do box: {readIn(chosen)} de {chosen.length}</span>{tags.length > 0 && <span>Tags herdadas: {tags.join(', ')}</span>}
              </div>
              <div className="ml-auto flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost" onClick={() => onClose()}>Cancelar</button>
                {!box && <button type="submit" className="btn btn-outline" disabled={save.isPending} onClick={() => setAgain(true)}>Salvar e adicionar outro</button>}
                <button type="submit" className="btn btn-accent px-6" disabled={save.isPending} onClick={() => setAgain(false)}>
                  {save.isPending && <Loader2 size={14} className="animate-spin" />} Salvar box</button>
              </div>
            </div>
          </form>
        </div>
      </div>
      {newBook !== null && <ItemDialog schema={schema} preset={{ title: newBook, box: form.name.trim(), publisher: form.publisher, authors: form.authors.join('; ') }} onClose={closeBook} />}
    </>,
    document.body,
  )
}
