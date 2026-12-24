import { useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Collection, type Item } from '../lib/api'
import { ColIcon } from '../components/brand'
import { meta } from '../lib/meta'
import { flag } from '../lib/flags'
import { parseTracklist } from '../lib/tracks'
import { Star } from 'lucide-react'
import { cloth } from '../lib/books'
import { buildSeries, dateShort, first, hash, list, money, parseComic, useAll, useRegistry } from '../lib/data'
import { ComicCover, DeviceImg, Ficha, Img, Loading, SectionHead, Sleeve, Spine } from '../components/ui'
import { PhotoRow } from '../components/Photos'
import { Book3D, type Face } from '../components/Book3D'
import { STATUSES, booksIn, boxFor, refreshBooks, statusData, statusOf, useBoxes, usePatchBook } from '../lib/books'
import Markdown from '../components/Markdown'
import { SpotifyRecord } from '../components/Spotify'
import ItemDialog from '../components/ItemDialog'
import { DeviceStatus, isGift, isPending, regE } from './Items'
import { useToggleRead } from './Shelf'
import { Dots, Who, WhoList } from '../components/Who'

const today = () => new Date().toLocaleDateString('sv')

function useImage(col: string, id: string) {
  const qc = useQueryClient()
  const ref = useRef<HTMLInputElement>(null)
  const up = useMutation({
    mutationFn: (f: File) => api.uploadImage(col, id, f),
    onSuccess: (it) => { qc.setQueryData(['item', col, id], it); qc.invalidateQueries({ queryKey: ['items', col] }) },
  })
  const input = <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) up.mutate(f); e.target.value = '' }} />
  return { input, pick: () => ref.current?.click(), busy: up.isPending, error: up.error as Error | null }
}

function Crumbs({ col, tab, last }: { col: string; tab?: [string, string]; last: string }) {
  const m = meta[col]
  const t = tab ?? [m.home, m.tabs.find((x) => x.key === m.home)?.label ?? '']
  return (
    <nav aria-label="Trilha" className="mono mb-10 flex flex-wrap items-center gap-2.5 text-[12px] text-muted">
      <ColIcon col={col} size={16} />
      <Link to={`/c/${col}`} className="hover:text-ink">{({ vinyl: 'Discos de Vinil', book: 'Livros', comic: 'Quadrinhos', electronic: 'Eletrônicos' } as Record<string, string>)[col]}</Link>
      <span>/</span><Link to={`/c/${col}/${t[0]}`} className="hover:text-ink">{t[1]}</Link>
      <span>/</span><span className="text-ink">{last}</span>
    </nav>
  )
}

function Tracklist({ text }: { text: unknown }) {
  const sides = parseTracklist(text)
  if (!sides.length) return null
  return (
    <div className="mt-14">
      <SectionHead title="Faixas" aside={`${sides.reduce((s, x) => s + x.tracks.length, 0)} faixas`} />
      <div className="grid gap-10 sm:grid-cols-2">
        {sides.map((s) => (
          <div key={s.side}>
            <div className="eyebrow mb-3">{s.side ? `Lado ${s.side}` : 'Faixas'}</div>
            <ol>
              {s.tracks.map((t, i) => (
                <li key={i} className="grid grid-cols-[34px_minmax(0,1fr)_auto] gap-3 border-b border-line py-2 text-[14px]">
                  <span className="mono text-[11px] leading-6 text-faint">{t.pos}</span><span>{t.title}</span><span className="mono text-[11px] leading-6 text-muted">{t.dur}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </div>
  )
}

function Notes({ text, title = 'Notas' }: { text: unknown; title?: string }) {
  if (typeof text !== 'string' || !text.trim()) return null
  return <div className="mt-10"><div className="label mb-3 text-[10px]">{title}</div><Markdown>{text}</Markdown></div>
}

/* ───────────── Disco ───────────── */
function Disco({ it, schema, onEdit }: { it: Item; schema: Collection; onEdit: () => void }) {
  const { data: all } = useAll('vinyl')
  const reg = useRegistry('vinyl')
  const img = useImage('vinyl', it.id)
  const d = it.data
  const no = reg.get(it.id)
  const items = all?.items ?? []
  const ranked = [...items].filter((x) => typeof x.data.price === 'number' && x.data.price > 0).sort((a, b) => Number(b.data.price) - Number(a.data.price))
  const rank = ranked.findIndex((x) => x.id === it.id) + 1
  const ctx = rank === 1 ? 'O disco mais caro do acervo' : rank && rank <= 10 ? `Entre os 10 mais caros do acervo` : rank === ranked.length && rank ? 'O disco mais barato do acervo' : rank ? 'Posição por valor pago' : ''
  const g = list(d.genres)
  const related = items.filter((x) => x.id !== it.id && ((d.label && x.data.label === d.label) || list(x.data.genres).some((y) => g.includes(y)))).sort((a, b) => Number(b.data.label === d.label) - Number(a.data.label === d.label)).slice(0, 6)
  return (
    <>
      <Crumbs col="vinyl" tab={['gallery', 'Galeria']} last={no ? `Nº ${no}` : String(d.title)} />
      <div className="grid gap-14 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <Sleeve item={it} full dim={isPending(it)} className="shadow-[0_40px_60px_-30px_rgba(0,0,0,.95)]" />
          <div className="meta mt-3 flex justify-between">{img.input}
            <span>{it.image ? `Capa${d.image_source ? ` · ${d.image_source}` : ''}` : 'Sem capa cadastrada'}</span>
            <button className="hover:text-ink" onClick={img.pick} disabled={img.busy}>{img.busy ? 'Enviando…' : 'Trocar imagem'}</button>
          </div>
          {img.error && <p className="mt-2 text-[12px] text-[#e8907f]">{img.error.message}</p>}
          <SpotifyRecord key={it.id} item={it} />
        </div>
        <div className="lg:col-span-6">
          <div className="flex items-start justify-between gap-4">
            <div className="eyebrow mt-3">Registro Nº {no ?? '—'}</div>
            <button className="btn" data-shortcut="edit" onClick={onEdit}>Editar</button>
          </div>
          <h1 className="serif mt-4 text-[clamp(44px,5vw,68px)] font-normal leading-[.98]">{d.title}</h1>
          <div className="mt-3 text-[20px] text-muted"><WhoList kind="artists" names={list(d.artists)} size={28} /></div>
          <div className="mt-6 flex flex-wrap gap-2">
            {isPending(it) && <span className="mono bg-accent px-2 py-1 text-[10px] uppercase tracking-[.1em] text-on-accent">◷ A caminho</span>}
            {isGift(it) && <span className="mono bg-paper px-2 py-1 text-[10px] uppercase tracking-[.1em] text-bg">Presente</span>}
            {g.map((x) => <Link key={x} to={`/c/vinyl/gallery?f.genres=${encodeURIComponent(x)}`} className="tag-label">{x}</Link>)}
            {d.first_pressing === true && <span className="tag-label">1ª prensagem</span>}
          </div>
          <div className="mt-8">
            <Ficha labelWidth={170} rows={[
              ['Artista', list(d.artists).length > 0 && <WhoList kind="artists" names={list(d.artists)} />],
              ['Lançamento', d.release_year],
              ['Prensagem', d.pressing_year && `${d.pressing_year}${d.first_pressing ? ' · 1ª prensagem' : ' · reedição'}`],
              ['Selo', d.label && <Dots parts={[<Who key="l" kind="labels" name={String(d.label)} />, d.label_country && String(d.label_country)]} />],
              ['Edição', d.edition],
              ['Formato', d.format],
              ['País', d.country && `${flag(String(d.country))} ${d.country}`],
              ['Gêneros', g.join(', ')],
              ['Procedência', d.store && <Who kind="stores" name={String(d.store)} />],
              ['Valor pago', typeof d.price === 'number' ? (d.price ? money(d.price) : 'presente') : ''],
              ['Cadastrado', dateShort(d.purchase_date) || 'a caminho'],
              ['Discogs', d.discogs_id && <a className="hover:text-accent" href={`https://www.discogs.com/release/${d.discogs_id}`} target="_blank" rel="noreferrer">release {d.discogs_id} · ver no Discogs ↗</a>],
            ]} />
          </div>
          {rank > 0 && ctx && (
            <div className="mt-8 flex items-center justify-between border border-line bg-surface px-5 py-4">
              <div><div className="label text-[10px]">No contexto da coleção</div><div className="serif mt-1 text-[20px]">{ctx}</div></div>
              <span className="mono text-[12px] text-accent">{rank} de {ranked.length}</span>
            </div>
          )}
          <Notes text={d.notes} />
        </div>
      </div>
      <Tracklist text={d.tracklist} />
      {related.length > 0 && (
        <div className="mt-20">
          <SectionHead title={`Também ${d.label ? `da ${d.label}` : ''}${d.label && g[0] ? ' e ' : ''}${g[0] ? `de ${g[0]}` : ''}`} aside="mesmo selo · mesma cena" />
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-6">
            {related.map((r) => (
              <Link key={r.id} to={`/c/vinyl/item/${r.id}`} className="group">
                <Sleeve item={r} className="transition group-hover:-translate-y-1" />
                <div className="serif mt-2 truncate text-[17px]">{r.data.title}</div>
                <div className="truncate text-[11px] text-muted"><WhoList kind="artists" names={list(r.data.artists)} size={16} /></div>
              </Link>
            ))}
          </div>
        </div>
      )}
      <ItemNav col="vinyl" it={it} schema={schema} />
    </>
  )
}

/* ───────────── Livro ───────────── */
function Livro({ it, onEdit }: { it: Item; onEdit: () => void }) {
  const { data: all } = useAll('book')
  const patch = usePatchBook()
  const qc = useQueryClient()
  const { data: registered } = useBoxes()
  const [face, setFace] = useState<Face>('3d')
  const photo = useMutation({
    mutationFn: ({ side, blob }: { side: 'spine' | 'back'; blob?: Blob }): Promise<unknown> => (blob ? api.uploadSide(it.id, side, blob) : api.removeSide(it.id, side)),
    onSuccess: () => refreshBooks(qc),
  })
  const cover = useMutation({
    mutationFn: (blob?: Blob): Promise<unknown> => (blob ? api.uploadImage('book', it.id, new File([blob], 'capa.jpg', { type: blob.type })) : api.removeImage('book', it.id)),
    onSuccess: () => refreshBooks(qc),
  })
  const d = it.data
  const authors = list(d.authors)
  const tag = first(d.tags)
  const shelf = (all?.items ?? []).filter((x) => x.id !== it.id && (list(x.data.authors).some((a) => authors.includes(a)) || (tag && list(x.data.tags).includes(tag)))).slice(0, 40)
  const surname = (n: string) => n.split(/\s+/).pop() ?? n
  const catalog = [
    `${authors[0] ? `${surname(authors[0])}, ${authors[0].split(/\s+/).slice(0, -1).join(' ')}.` : ''}`,
    `  ${d.title}${authors.length ? ` / ${authors.join(', ')}` : ''}.${d.publisher ? ` — ${d.publisher}` : ''}${d.year ? `, ${d.year}` : ''}.`,
    d.pages ? `  ${d.pages} p.` : '',
    d.isbn ? `  ISBN ${d.isbn}` : '',
    '',
    `  ${[...list(d.types), ...list(d.tags)].map((x, i) => `${i + 1}. ${x}.`).join(' ')} I. Título.`,
  ].filter((l, i) => l || i === 4).join('\n')
  const box = boxFor(registered, it)
  const volumes = box ? booksIn(all?.items ?? [], box.name) : []
  const at = volumes.findIndex((x) => x.id === it.id)
  return (
    <>
      <Crumbs col="book" tab={tag ? ['shelf', tag] : undefined} last={`${surname(authors[0] ?? '')}${d.year ? `, ${d.year}` : ''}` || String(d.title)} />
      <div className="grid gap-14 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <div className="bg-surface py-6"><Book3D item={it} height={360} face={face} drag /></div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="meta">arraste para girar</span>
            <div className="seg">
              {([['3d', '3D'], ['front', 'Capa'], ['spine', 'Lombada']] as [Face, string][]).map(([f, l]) => <button key={f} data-on={face === f} onClick={() => setFace(f)}>{l}</button>)}
            </div>
          </div>
          <div className="label mb-1 mt-8 text-[10px]">Imagens do livro</div>
          <PhotoRow label="Capa" empty="gerada pelo CALM" url={it.image?.url} busy={cover.isPending} onPick={(b) => cover.mutateAsync(b)}
            onRemove={it.image?.cached ? () => cover.mutate(undefined) : undefined} />
          <PhotoRow label="Lombada" empty="desenhada pelo CALM" url={it.spine} busy={photo.isPending} onPick={(blob) => photo.mutateAsync({ side: 'spine', blob })} onRemove={() => photo.mutate({ side: 'spine' })} />
          <PhotoRow label="Contracapa · opcional" url={it.back} busy={photo.isPending} onPick={(blob) => photo.mutateAsync({ side: 'back', blob })} onRemove={() => photo.mutate({ side: 'back' })} />
          {(cover.error || photo.error) && <p className="mt-2 text-[12px] text-[#e8907f]">{(cover.error || photo.error)!.message}</p>}
          <p className="meta mt-3 leading-relaxed">A lombada fica melhor com ao menos 60 px de largura. Sem foto, o CALM gera capa e lombada com a cor da prateleira.</p>
        </div>
        <div className="lg:col-span-8">
          <div className="flex items-start justify-between gap-4">
            <div className="label text-[10px]">Private library · ficha editorial</div>
            <div className="flex gap-2">
              <button className="btn px-3" aria-pressed={d.favorite === true} title={d.favorite ? 'Tirar dos favoritos' : 'Marcar como favorito'} disabled={patch.isPending}
                onClick={() => patch.mutate({ it, data: { favorite: d.favorite !== true } })}><Star size={15} fill={d.favorite ? 'currentColor' : 'none'} className={d.favorite ? 'text-accent' : ''} /></button>
              <button className="btn" data-shortcut="edit" onClick={onEdit}>Editar</button>
            </div>
          </div>
          <h1 className="serif mt-3 max-w-[760px] text-[clamp(48px,6vw,80px)] font-normal leading-[.95]">{d.title}</h1>
          {d.subtitle && <p className="serif mt-2 text-[28px] italic text-muted">{d.subtitle}</p>}
          <div className="serif mt-4 text-[24px] italic text-muted"><WhoList kind="authors" names={authors} size={28} /></div>
          <div className="mt-8 grid max-w-[640px] grid-cols-2 border border-line sm:grid-cols-4">
            {([['Páginas', d.pages], ['Publicação', d.year], ['Editora', d.publisher], ['Formato', d.format]] as [string, unknown][]).map(([l, v]) => (
              <div key={l} className="min-w-0 border-line p-4 sm:border-r sm:last:border-r-0"><div className="serif truncate text-[24px] leading-none">{v ? String(v) : '—'}</div><div className="label mt-2 text-[9px]">{l}</div></div>
            ))}
          </div>
          <div className="mt-4 grid max-w-[640px] grid-cols-3 gap-2">
            {STATUSES.map(([st, label]) => <button key={st} className={`btn min-h-11 ${statusOf(it) === st ? 'btn-ink' : ''}`} disabled={patch.isPending} onClick={() => patch.mutate({ it, data: statusData(st) })}>{label}</button>)}
          </div>
          {box && (
            <div className="mt-6 flex max-w-[640px] flex-wrap items-center gap-5 border border-line bg-surface p-4">
              {box.spine ? <img src={box.spine} alt="" className="h-20 w-auto" /> : <span aria-hidden className="h-20 w-8" style={{ background: cloth(box.name) }} />}
              <div className="min-w-0 flex-1">
                <div className="label text-[9px]">Parte do box</div>
                <div className="serif mt-1 text-[20px] leading-tight">{box.name} · volume {at + 1} de {volumes.length}</div>
                <div className="mono mt-2 flex flex-wrap gap-x-5 text-[11px] text-accent">
                  {volumes[at - 1] && <Link to={`/c/book/item/${volumes[at - 1].id}`} className="hover:underline">← {volumes[at - 1].data.title}</Link>}
                  {volumes[at + 1] && <Link to={`/c/book/item/${volumes[at + 1].id}`} className="hover:underline">{volumes[at + 1].data.title} →</Link>}
                </div>
              </div>
              <Link to={`/c/book/box/${box.id}`} className="btn">Ver box</Link>
            </div>
          )}
          <div className="mt-10 grid gap-8 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <Ficha labelWidth={170} rows={[
                ['Título', d.title], ['Autoria', authors.length > 0 && <WhoList kind="authors" names={authors} />], ['País', d.country && `${flag(String(d.country))} ${d.country}`], ['Tipo', list(d.types).join(', ')],
                ['Tags', list(d.tags).join(', ')], ['Publicação original', d.year], ['Páginas', d.pages], ['Editora', d.publisher], ['ISBN', d.isbn && <span className="mono">{d.isbn}</span>],
                ['Formato', d.format], ['Cadastrado', dateShort(d.purchase_date)],
              ]} />
            </div>
            <div className="xl:col-span-5">
              <div className="border border-ink p-4">
                <div className="label border-b border-line pb-2 text-[9px]">Ficha catalográfica</div>
                <pre className="mono mt-3 whitespace-pre-wrap text-[11px] leading-relaxed">{catalog}</pre>
              </div>
              <div className="label mt-6 text-[10px]">Notas de leitura</div>
              {typeof d.notes === 'string' && d.notes.trim() ? <div className="mt-2"><Markdown>{d.notes}</Markdown></div>
                : <button data-shortcut="edit" onClick={onEdit} className="serif mt-2 text-left text-[18px] italic text-muted hover:text-ink">Escreva aqui quando começar.</button>}
            </div>
          </div>
        </div>
      </div>
      {shelf.length > 0 && (
        <div className="mt-20">
          <SectionHead title="Na mesma prateleira" aside={[surname(authors[0] ?? ''), tag].filter(Boolean).join(' · ')} />
          <div className="overflow-x-auto pt-5"><div className="shelf w-max min-w-full">
            {shelf.map((b) => <Link key={b.id} to={`/c/book/item/${b.id}`} className="contents"><Spine item={b} on={b.id === it.id} /></Link>)}
          </div></div>
        </div>
      )}
    </>
  )
}

/* ───────────── Edição (HQ) ───────────── */
function Edicao({ it, onEdit }: { it: Item; onEdit: () => void }) {
  const { data: all } = useAll('comic')
  const toggle = useToggleRead('comic')
  const img = useImage('comic', it.id)
  const d = it.data
  const ref = parseComic(String(d.title))
  const series = useMemo(() => buildSeries(all?.items ?? []).find((s) => s.name.toLowerCase() === ref.series.toLowerCase()), [all, ref.series])
  const seq = series ? Array.from({ length: series.max }, (_, k) => k + 1).filter((v) => ref.volume == null || Math.abs(v - ref.volume) <= 3) : []
  return (
    <>
      <Crumbs col="comic" tab={series ? ['series', ref.series] : ['gallery', 'Capas']} last={ref.volume != null ? `Volume ${ref.volume}` : String(d.title)} />
      <div className="grid gap-14 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="relative">
            <ComicCover item={it} big seal={!it.image} />
            {ref.volume != null && (
              <div className="absolute -right-2 -top-4 grid size-24 sm:-right-4 rotate-[8deg] place-items-center rounded-full border-2 border-[#1E1A14] bg-[#E8B22E] text-[#1E1A14]">
                <div className="text-center leading-none"><div className="mono text-[9px] uppercase tracking-[.14em]">Edição</div><div className="anton text-[38px] italic">{ref.volume}</div></div>
              </div>
            )}
          </div>
          {img.input}
          <button onClick={img.pick} disabled={img.busy} className="meta mt-4 w-full border border-dashed border-line py-4 text-center hover:border-muted hover:text-ink">
            {img.busy ? 'Enviando…' : it.image ? 'Trocar a foto da capa' : 'Enviar a foto da capa'}
          </button>
        </div>
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-center gap-3">
            {d.publisher && <span className="mono bg-paper px-2 py-0.5 text-[11px] uppercase text-bg">{d.publisher}</span>}
            <span className="label text-[10px]">{[first(d.tags), d.country, d.year].filter(Boolean).join(' · ')}</span>
          </div>
          <h1 className="anton mis mt-4 text-[clamp(64px,9vw,120px)] font-normal uppercase leading-[.86] text-paper">{ref.series}</h1>
          {ref.subtitle && <div className="cond mt-2 text-[clamp(32px,4vw,52px)] font-extrabold uppercase leading-none">{ref.subtitle}</div>}
          <div className="mono mt-3 text-[12px] text-muted"><Dots parts={[ref.volume != null && `Volume ${ref.volume}`, list(d.authors).length > 0 && <WhoList kind="authors" names={list(d.authors)} />, d.pages && `${d.pages} páginas`]} /></div>
          <div className="mt-7 flex gap-2">
            <button className="btn btn-ink cond min-h-11 px-5 text-[16px] font-semibold uppercase" disabled={toggle.isPending} onClick={() => toggle.mutate({ it, read: d.read !== true })}>
              {d.read === true ? 'Marcar como não lido' : 'Marcar como lido'}</button>
            <button className="btn btn-outline cond min-h-11 px-5 text-[16px] font-semibold uppercase" data-shortcut="edit" onClick={onEdit}>Editar</button>
          </div>
          <div className="mt-8">
            <Ficha dashed labelWidth={170} rows={[
              ['Série', series ? <Link className="hover:text-accent" to={`/c/comic/series?s=${encodeURIComponent(series.name)}`}>{series.name}</Link> : ref.series],
              ['Volume', ref.volume != null && `${ref.volume}${series ? ` de ${series.max}` : ''}`], ['Título', ref.subtitle ?? d.title], ['Editora', d.publisher], ['Ano', d.year],
              ['Páginas', d.pages], ['Roteiro', list(d.authors).length > 0 && <WhoList kind="authors" names={list(d.authors)} />], ['País', d.country && `${flag(String(d.country))} ${d.country}`], ['Universo', d.universe],
              ['Tags', list(d.tags).join(', ')], ['Leitura', d.read === true ? 'Lido' : 'Na pilha'], ['Cadastrado', dateShort(d.purchase_date)],
            ]} />
          </div>
          <Notes text={d.notes} />
        </div>
      </div>
      {series && seq.length > 1 && (
        <div className="mt-20">
          <SectionHead cond title="Sequência da série" aside={<Link className="link" to={`/c/comic/series?s=${encodeURIComponent(series.name)}`}>Ver a série inteira →</Link>} />
          <div className="grid grid-cols-3 gap-5 sm:grid-cols-5 lg:grid-cols-7">
            {seq.map((v) => {
              const x = series.items.find((i) => i.vol === v)
              return x ? (
                <Link key={v} to={`/c/comic/item/${x.id}`} className={`block ${x.id === it.id ? 'outline outline-1 outline-offset-4 outline-muted' : ''}`}><ComicCover item={x} /></Link>
              ) : (
                <div key={v} className="hatch grid aspect-[2/3] place-items-center border border-dashed border-accent/70 text-center">
                  <div><div className="anton text-[40px] text-muted">{v}</div><div className="mono text-[9px] uppercase tracking-[.14em] text-muted">falta</div></div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}

/* ───────────── Aparelho ───────────── */
function Barcode({ seed }: { seed: string }) {
  const h = hash(seed)
  const bars = Array.from({ length: 96 }, (_, i) => ((h >> (i % 29)) ^ (i * 7)) % 3)
  return <div aria-hidden className="flex h-5 items-stretch gap-[1px] overflow-hidden">{bars.map((b, i) => <span key={i} className="bg-[#141719]" style={{ width: b + 1 }} />)}</div>
}

function Aparelho({ it, onEdit }: { it: Item; onEdit: () => void }) {
  const reg = useRegistry('electronic')
  const img = useImage('electronic', it.id)
  const d = it.data
  const code = regE(reg.get(it.id))
  const specs = typeof d.specs === 'string' ? d.specs.split('\n').map((l) => l.split(/:\s*/)).filter((p) => p[0]?.trim()) : []
  const start = String(d.purchase_date ?? ''), end = String(d.warranty_until ?? '')
  const pct = start && end ? Math.max(0, Math.min(100, ((Date.now() - +new Date(start)) / (+new Date(end) - +new Date(start))) * 100)) : 0
  return (
    <>
      <Crumbs col="electronic" tab={d.category ? ['catalog', String(d.category)] : undefined} last={code} />
      <div className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <div className="border border-line bg-surface p-5">
            <div className="label text-[9px]">Fig. 01 · Vista frontal</div>
            <DeviceImg item={it} full className="mx-auto mt-4 aspect-[4/3] w-[92%]" label="Foto do equipamento" />
            <div className="meta mt-3 flex justify-between">{img.input}
              <span>{d.image_source ? `fonte · ${d.image_source}` : ''}</span>
              <button className="hover:text-ink" onClick={img.pick} disabled={img.busy}>{img.busy ? 'Enviando…' : it.image ? 'Trocar foto' : 'Enviar foto'}</button>
            </div>
          </div>
          {specs.length > 0 && (
            <div className="mt-12">
              <SectionHead title="Especificações" aside={`${specs.length} linhas`} />
              <dl className="border border-line">
                {specs.map(([k, ...v], i) => (
                  <div key={i} className="grid grid-cols-[170px_minmax(0,1fr)] border-b border-line last:border-0">
                    {v.length ? <><dt className="label border-r border-line bg-surface-2 px-3 py-2.5 text-[10px]">{k}</dt><dd className="mono m-0 px-3 py-2 text-[12px]">{v.join(': ')}</dd></>
                      : <dd className="m-0 col-span-2 px-3 py-2 text-[13px]">{k}</dd>}
                  </div>
                ))}
              </dl>
            </div>
          )}
          <Notes text={d.notes} title="Notas e histórico" />
        </div>
        <div className="lg:col-span-6">
          <div className="label text-[10px]" style={{ color: 'var(--accent)' }}>Technical inventory · ficha técnica</div>
          <h1 className="serif mt-3 text-[clamp(40px,5vw,60px)] font-normal leading-none">{d.title}</h1>
          <div className="mono mt-3 text-[12px] text-muted">{[d.brand, d.type, d.category].filter(Boolean).join('  ·  ')}</div>
          <div className="mt-8 bg-[#E3E6E8] p-4 text-[#141719]">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="mono text-[9px] uppercase tracking-[.12em] opacity-70">CALM · Patrimônio</div>
                <div className="mono mt-1 text-[28px] leading-none">{code}</div>
                <div className="mt-3"><Barcode seed={it.id} /></div>
              </div>
              <div aria-hidden className="grid size-14 shrink-0 grid-cols-7 grid-rows-7">
                {Array.from({ length: 49 }, (_, i) => <span key={i} className={(hash(it.id + i) & 1) || [0, 6, 42, 48, 8, 12, 36, 40].includes(i) ? 'bg-[#141719]' : ''} />)}
              </div>
            </div>
          </div>
          <p className="meta mt-2">Etiqueta para colar no equipamento.</p>
          <div className="mt-8">
            <Ficha boxed labelWidth={150} rows={[
              ['Fabricante', d.brand], ['Modelo', d.title], ['Tipo', d.type], ['Categoria', d.category], ['Nº de série', d.serial && <span className="mono">{d.serial}</span>],
              ['Aquisição', dateShort(d.purchase_date)], ['Valor', typeof d.price === 'number' && money(d.price)], ['Loja', d.store && <Who kind="stores" name={String(d.store)} />],
              ['Garantia até', end && <>{dateShort(end)} {end < today() && <span className="meta ml-2">vencida</span>}</>],
              // oxlint-disable-next-line react/jsx-key -- tuple cell, not a list item; Ficha assigns keys
              ['Status', <span className="flex flex-wrap items-center gap-2"><DeviceStatus item={it} />{list(d.status).map((s) => <span key={s} className="mono text-[11px] text-muted">{s}</span>)}</span>],
              ['Referência', d.reference_link && <a className="break-all hover:text-accent" href={String(d.reference_link)} target="_blank" rel="noreferrer">{String(d.reference_link).replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)}… ↗</a>],
            ]} />
          </div>
          {start && end && (
            <div className="mt-8">
              <div className="label text-[10px]">Garantia</div>
              <div className="mt-2 h-1.5 bg-surface-2"><div className="h-full" style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--faint)' : 'var(--accent)' }} /></div>
              <div className="mono mt-1.5 flex justify-between text-[11px] text-muted"><span>{dateShort(start)}</span><span>{dateShort(end)}</span></div>
            </div>
          )}
          <div className="mt-8 grid grid-cols-2 gap-2">
            <button className="btn btn-ink min-h-11" data-shortcut="edit" onClick={onEdit}>Editar ficha</button>
            {d.reference_link ? <a className="btn btn-outline min-h-11" href={String(d.reference_link)} target="_blank" rel="noreferrer">Página do fabricante ↗</a> : <span />}
          </div>
        </div>
      </div>
    </>
  )
}

/** Previous / next by registry number. */
function ItemNav({ col, it }: { col: string; it: Item; schema: Collection }) {
  const reg = useRegistry(col)
  const { data } = useAll(col)
  const no = reg.get(it.id)
  if (!no || !data) return null
  const byNo = new Map([...reg.entries()].map(([id, n]) => [n, id]))
  const prev = byNo.get(no - 1), next = byNo.get(no + 1)
  const title = (id?: string) => data.items.find((x) => x.id === id)?.data.title
  return (
    <div className="mt-20 grid grid-cols-2 border-t border-line pt-5">
      {prev ? <Link to={`/c/${col}/item/${prev}`} className="group"><div className="meta">← Nº {no - 1}</div><div className="serif mt-1 truncate text-[20px] group-hover:text-accent">{title(prev)}</div></Link> : <span />}
      {next ? <Link to={`/c/${col}/item/${next}`} className="group text-right"><div className="meta">Nº {no + 1} →</div><div className="serif mt-1 truncate text-[20px] group-hover:text-accent">{title(next)}</div></Link> : <span />}
    </div>
  )
}

export default function ItemPage() {
  const { col = '', id = '' } = useParams()
  const { data: schema } = useQuery({ queryKey: ['schema', col], queryFn: () => api.schema(col) })
  const { data: it, error } = useQuery({ queryKey: ['item', col, id], queryFn: () => api.get(col, id) })
  const [edit, setEdit] = useState(false)
  if (error) return <div data-collection={col}><p className="text-[#e8907f]">Item não encontrado.</p><Link className="link" to={`/c/${col}`}>← Voltar à coleção</Link></div>
  if (!schema || !it) return <Loading />
  const onEdit = () => setEdit(true)
  return (
    <div className="rise" data-collection={col} key={id}>
      {col === 'vinyl' ? <Disco it={it} schema={schema} onEdit={onEdit} />
        : col === 'book' ? <Livro it={it} onEdit={onEdit} />
        : col === 'comic' ? <Edicao it={it} onEdit={onEdit} />
        : col === 'electronic' ? <Aparelho it={it} onEdit={onEdit} />
        : <Img item={it} />}
      {edit && <ItemDialog schema={schema} id={id} onClose={() => setEdit(false)} onDeleted={`/c/${col}`} />}
    </div>
  )
}
