import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, boxes, type Box, type BoxSide, type Collection } from '../lib/api'
import { first, list, num, useAll } from '../lib/data'
import { STATUSES, boxAuthors, boxPublisher, booksIn, cloth, pagesOf, readIn, refreshBooks, statusData, statusOf, useBoxes, usePatchBook } from '../lib/books'
import { Box3D } from '../components/Book3D'
import { PhotoRow } from '../components/Photos'
import BoxDialog, { BookPicker, useReorder } from '../components/BoxDialog'
import ItemDialog from '../components/ItemDialog'
import Dropdown from '../components/Dropdown'
import Modal from '../components/Modal'
import Markdown from '../components/Markdown'
import { ColIcon } from '../components/brand'
import { Empty, Loading } from '../components/ui'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function ReadBar({ books }: { books: { data: Record<string, unknown> }[] }) {
  return (
    <div className="flex h-1 gap-px" aria-hidden>
      {books.map((b, i) => <span key={i} className="flex-1" style={{ background: b.data.read === true ? 'var(--accent)' : b.data.reading === true ? '#9A4A37' : 'var(--line)' }} />)}
    </div>
  )
}

/** "Boxes" tab: every box with what is inside. */
export default function Boxes({ schema, onNew }: { schema: Collection; onNew: () => void }) {
  const { data: registered } = useBoxes()
  const { data: all } = useAll('book')
  const [q, setQ] = useState('')
  const [publisher, setPublisher] = useState('')
  const [reading, setReading] = useState('')
  const [author, setAuthor] = useState('')
  if (!registered || !all) return <Loading />
  const rows = registered.map((box) => ({ box, books: booksIn(all.items, box.name) }))
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }))
  const state = (r: (typeof rows)[number]) => (r.books.length > 0 && readIn(r.books) === r.books.length ? 'done' : r.books.some((b) => statusOf(b) !== 'want') ? 'doing' : 'todo')
  const shown = rows.filter((r) => (!q || norm(`${r.box.name} ${r.box.publisher} ${r.books.map((b) => b.data.title).join(' ')}`).includes(norm(q)))
    && (!publisher || boxPublisher(r.box, r.books) === publisher) && (!reading || state(r) === reading) && (!author || boxAuthors(r.box, r.books).includes(author)))
  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center gap-3 border-b border-line pb-5">
        <input className="input max-w-[280px]" data-shortcut="filter" aria-label="Buscar box" placeholder="Box, livro dentro, editora…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Dropdown label="Editora" value={publisher} onChange={setPublisher} options={uniq(rows.map((r) => boxPublisher(r.box, r.books)))} />
        <Dropdown label="Leitura" value={reading} onChange={setReading} options={[{ value: 'todo', label: 'Não começado' }, { value: 'doing', label: 'Em andamento' }, { value: 'done', label: 'Completo' }]} />
        <Dropdown label="Autoria" value={author} onChange={setAuthor} registry="authors" options={uniq(rows.flatMap((r) => boxAuthors(r.box, r.books)))} />
        <span className="meta ml-auto">{shown.reduce((s, r) => s + r.books.length, 0)} livros em boxes</span>
      </div>
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {shown.map(({ box, books }) => (
          <Link key={box.id} to={`/c/book/box/${box.id}`} className="block border border-line bg-surface p-5 transition hover:border-muted">
            <div className="grid min-h-[240px] place-items-center bg-surface-2"><Box3D box={box} books={books} height={200} /></div>
            <h2 className="serif mt-5 text-[28px] leading-none">{box.name}</h2>
            <div className="meta mt-1">{boxPublisher(box, books) || schema.label}</div>
            <div className="mono my-3 text-[11px] text-muted">{books.length} {books.length === 1 ? 'livro' : 'livros'} · {num(pagesOf(books))} páginas · {readIn(books)} de {books.length} lidos</div>
            <ReadBar books={books} />
            <ol className="mt-3">
              {books.map((b, i) => (
                <li key={b.id} className="flex gap-3 border-b border-line py-1.5 text-[13px] last:border-0">
                  <span className="mono text-[10px] leading-5 text-faint">{String(i + 1).padStart(2, '0')}</span>
                  <span className="min-w-0 flex-1 truncate">{b.data.title}</span>
                  <span className="mono text-[10px] uppercase leading-5 text-muted">{STATUSES.find(([s]) => s === statusOf(b))![1]}</span>
                </li>
              ))}
              {books.length === 0 && <li className="meta py-2">Vazio por enquanto.</li>}
            </ol>
          </Link>
        ))}
        <button type="button" onClick={onNew} className="hatch grid min-h-[240px] place-content-center gap-2 border border-dashed border-line p-8 text-center hover:border-accent">
          <span className="serif text-[26px]">+ Novo box</span>
          <span className="max-w-[260px] text-[13px] text-muted">Agrupe livros que já estão no acervo ou cadastre um box inteiro de uma vez.</span>
        </button>
      </div>
      <div className="mt-12 grid gap-8 border-t border-line pt-6 text-[13px] text-muted md:grid-cols-3">
        <p><b className="mb-1 block text-ink">Três jeitos de criar</b>Pelo menu “Novo box”, pelo campo Box dentro de “Novo livro”, ou pela página do box, adicionando um livro.</p>
        <p><b className="mb-1 block text-ink">Livros continuam livros</b>Leitura, notas e páginas são de cada um. O box só agrupa.</p>
        <p><b className="mb-1 block text-ink">Excluir um box</b>O CALM pergunta o que fazer com os livros. O padrão é manter e só desfazer o agrupamento.</p>
      </div>
    </div>
  )
}

function DeleteBox({ box, count, onClose, onDone }: { box: Box; count: number; onClose: () => void; onDone: () => void }) {
  const [books, setBooks] = useState(false)
  const del = useMutation({ mutationFn: () => boxes.remove(box.id, books), onSuccess: onDone })
  return (
    <Modal title="Excluir box?" eyebrow={box.name} onClose={onClose}>
      <fieldset className="space-y-3 text-[14px]">
        <label className="flex gap-3"><input type="radio" name="books" checked={!books} onChange={() => setBooks(false)} /> Manter os {count} livros no acervo e só desfazer o agrupamento</label>
        <label className="flex gap-3"><input type="radio" name="books" checked={books} onChange={() => setBooks(true)} /> Excluir o box e também os {count} livros (não dá para desfazer)</label>
      </fieldset>
      {del.error && <p className="mt-3 text-[13px] text-[#e8907f]">{del.error.message}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn btn-danger" disabled={del.isPending} onClick={() => del.mutate()}>{books ? 'Excluir box e livros' : 'Excluir só o box'}</button>
      </div>
    </Modal>
  )
}

export function BoxPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const { data: schema } = useQuery({ queryKey: ['schema', 'book'], queryFn: () => api.schema('book') })
  const { data: registered } = useBoxes()
  const { data: all } = useAll('book')
  const [edit, setEdit] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newBook, setNewBook] = useState(false)
  const [removing, setRemoving] = useState(false)
  const patch = usePatchBook()
  const box = registered?.find((b) => b.id === id)
  const books = box ? booksIn(all?.items ?? [], box.name) : []
  const order = useMutation({
    mutationFn: (ids: string[]) => boxes.setBooks(id, ids),
    onSuccess: () => refreshBooks(qc),
  })
  const reorder = useReorder(books.map((b) => b.id), (ids) => order.mutate(ids))
  const photo = useMutation({
    mutationFn: ({ side, blob }: { side: BoxSide; blob?: Blob }): Promise<unknown> => (blob ? boxes.upload(id, side, blob) : boxes.removeImage(id, side)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['boxes'] }),
  })
  if (!registered || !all || !schema) return <Loading />
  if (!box) return <div data-collection="book"><Empty>Box não encontrado. <Link className="link" to="/c/book/boxes">← Voltar aos boxes</Link></Empty></div>

  const years = books.map((b) => Number(b.data.year)).filter(Boolean)
  const span = years.length ? `${Math.min(...years)}${Math.max(...years) !== Math.min(...years) ? `–${String(Math.max(...years)).slice(2)}` : ''}` : '—'
  const titles = books.map((b) => String(b.data.title))
  const stats: [string, string | number][] = [['Livros', books.length], ['Páginas', num(pagesOf(books))], ['Editora', boxPublisher(box, books) || '—'], ['Publicação original', span]]
  const left = pagesOf(books.filter((b) => b.data.read !== true))
  return (
    <div className="rise" data-collection="book">
      <nav aria-label="Trilha" className="mono mb-10 flex flex-wrap items-center gap-2.5 text-[12px] text-muted">
        <ColIcon col="book" size={16} /><Link to="/c/book" className="hover:text-ink">Livros</Link>
        <span>/</span><Link to="/c/book/boxes" className="hover:text-ink">Boxes</Link><span>/</span><span className="text-ink">{box.name}</span>
      </nav>
      <div className="grid gap-14 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <div className="bg-surface py-8"><Box3D box={box} books={books} height={300} drag /></div>
          <p className="meta mt-2 text-center">arraste para girar</p>
          <div className="label mb-1 mt-8 text-[10px]">Imagens do box</div>
          {([['spine', 'Lombada do box', 'sem foto'], ['front', 'Frente do box', 'gerada · envie uma foto'], ['back', 'Verso · opcional', 'sem foto']] as [BoxSide, string, string][]).map(([side, label, empty]) => (
            <PhotoRow key={side} label={label} empty={empty} url={box[side]} busy={photo.isPending}
              onPick={(blob) => photo.mutateAsync({ side, blob })} onRemove={() => photo.mutate({ side })} />
          ))}
        </div>
        <div className="lg:col-span-8">
          <div className="flex items-start justify-between gap-4">
            <div className="label text-[10px]">Private library · box</div>
            <div className="flex gap-2">
              <button className="btn" data-shortcut="edit" onClick={() => setEdit(true)}>Editar</button>
              <button className="btn btn-danger" onClick={() => setRemoving(true)}>Excluir</button>
            </div>
          </div>
          <h1 className="serif mt-3 text-[clamp(48px,6vw,80px)] leading-[.95]">{box.name}</h1>
          {titles.length > 0 && <p className="serif mt-4 text-[22px] italic text-muted">{titles.length === 1 ? titles[0] : `${titles.slice(0, -1).join(', ')} e ${titles.at(-1)}`}</p>}
          <div className="mt-8 grid grid-cols-2 border border-line sm:grid-cols-4">
            {stats.map(([l, v]) => <div key={l} className="border-line p-4 sm:border-r sm:last:border-r-0"><div className="serif truncate text-[28px] leading-none">{v}</div><div className="label mt-2 text-[9px]">{l}</div></div>)}
          </div>
          <div className="mt-6"><ReadBar books={books} /><div className="mono mt-2 text-[11px] text-muted">{readIn(books)} de {books.length} lidos · {num(left)} páginas por ler</div></div>
          {box.notes.trim() && <div className="mt-6"><Markdown>{box.notes}</Markdown></div>}

          <div className="mt-10 flex items-baseline justify-between border-b border-ink pb-2">
            <span className="label text-[10px] text-ink">Livros no box · ordem do box</span><span className="meta">arraste para reordenar</span>
          </div>
          <ol>
            {books.map((b, i) => (
              <li key={b.id} {...reorder.row(i)} className="flex flex-wrap items-center gap-3 border-b border-line py-3">
                {reorder.handle(i)}
                <span className="mono w-5 text-[11px] text-faint">{String(i + 1).padStart(2, '0')}</span>
                <span aria-hidden className="h-9 w-2.5" style={{ background: cloth(b.data.title) }} />
                <Link to={`/c/book/item/${b.id}`} className="min-w-0 flex-1 hover:text-accent">
                  <span className="serif block truncate text-[20px] leading-tight">{b.data.title}</span>
                  <span className="meta">{[list(b.data.authors).join(', ') || first(box.authors), b.data.year && `publicado em ${b.data.year}`].filter(Boolean).join(' · ')}</span>
                </Link>
                <span className="mono text-[11px] text-muted">{b.data.pages ? `${b.data.pages} p.` : ''}</span>
                <div className="flex border border-line">
                  {STATUSES.map(([s, l]) => <button key={s} disabled={patch.isPending} onClick={() => patch.mutate({ it: b, data: statusData(s) })}
                    className={`mono border-r border-line px-2 py-1 text-[10px] uppercase last:border-r-0 ${statusOf(b) === s ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}>{l}</button>)}
                </div>
              </li>
            ))}
          </ol>
          {(order.error || patch.error) && <p className="mt-2 text-[12px] text-[#e8907f]">{(order.error || patch.error)!.message}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn" onClick={() => setAdding(!adding)}>+ Vincular livro do acervo</button>
            <button className="btn" onClick={() => setNewBook(true)}>+ Cadastrar livro novo no box</button>
          </div>
          {adding && <div className="mt-4"><BookPicker items={all.items} chosen={books.map((b) => b.id)}
            onPick={(x) => order.mutate([...books.map((b) => b.id), x])} onCreate={() => setNewBook(true)} /></div>}
          <p className="meta mt-4">Os livros continuam sendo livros normais; na estante o box conta como um objeto só.</p>
        </div>
      </div>
      {edit && <BoxDialog schema={schema} box={box} onClose={() => setEdit(false)} />}
      {newBook && <ItemDialog schema={schema} preset={{ box: box.name, publisher: box.publisher, authors: box.authors.join('; ') }} onClose={() => { setNewBook(false); refreshBooks(qc) }} />}
      {removing && <DeleteBox box={box} count={books.length} onClose={() => setRemoving(false)} onDone={() => { nav('/c/book/boxes'); refreshBooks(qc) }} />}
    </div>
  )
}
