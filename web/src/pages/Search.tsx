import { Link, useSearchParams } from 'react-router-dom'
import { useQueries } from '@tanstack/react-query'
import { api } from '../lib/api'
import { noun } from '../lib/meta'
import { list } from '../lib/data'
import { findTrack } from '../lib/tracks'
import { BookCover, ComicCover, DeviceImg, Loading, SectionHead, Sleeve } from '../components/ui'
import { WhoList } from '../components/Who'

const COLS = ['vinyl', 'book', 'comic', 'electronic']
const TITLES: Record<string, string> = { vinyl: 'Discos de Vinil', book: 'Livros', comic: 'Quadrinhos', electronic: 'Eletrônicos' }

export default function SearchPage() {
  const [sp] = useSearchParams()
  const q = sp.get('q') ?? ''
  const res = useQueries({
    queries: COLS.map((c) => ({ queryKey: ['items', c, 'search', q], queryFn: () => api.items(c, new URLSearchParams({ q, per_page: '12', sort: 'title' })), enabled: !!q })),
  })
  const total = res.reduce((s, r) => s + (r.data?.total ?? 0), 0)
  const loading = res.some((r) => r.isLoading)

  return (
    <div className="rise">
      <div className="eyebrow">Busca no arquivo</div>
      <h1 className="serif mt-3 text-[clamp(44px,6vw,72px)] font-normal leading-none">“{q}”</h1>
      <p className="mono mt-3 text-[12px] text-muted">{loading ? 'procurando…' : `${total} ${total === 1 ? 'resultado' : 'resultados'} em quatro coleções`}</p>
      {loading && <Loading />}
      {COLS.map((c, i) => {
        const d = res[i].data
        if (!d || d.total === 0) return null
        return (
          <section key={c} data-collection={c} className="mt-16">
            <SectionHead n={String(i + 1).padStart(2, '0')} title={<span style={{ color: 'var(--ink)' }}>{TITLES[c]}</span>}
              aside={<Link className="link" to={`/c/${c}/gallery?q=${encodeURIComponent(q)}`}>{d.total} {noun(c, d.total)} · ver todos →</Link>} />
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 lg:grid-cols-6">
              {d.items.map((it) => {
                const track = c === 'vinyl' ? findTrack(it.data.tracklist, q) : undefined
                return (
                  <Link key={it.id} to={`/c/${c}/item/${it.id}`} className="group block">
                    <div className="transition group-hover:-translate-y-1">
                      {c === 'vinyl' ? <Sleeve item={it} /> : c === 'book' ? <BookCover item={it} /> : c === 'comic' ? <ComicCover item={it} /> : <DeviceImg item={it} className="aspect-square" label="sem foto" />}
                    </div>
                    <div className={`mt-2 line-clamp-2 leading-tight ${c === 'comic' ? 'cond text-[16px] font-semibold uppercase' : 'serif text-[17px]'}`}>{it.data.title}</div>
                    <div className="truncate text-[11px] text-muted">{it.data.artists ? <WhoList kind="artists" names={list(it.data.artists)} size={16} /> : it.data.authors ? <WhoList kind="authors" names={list(it.data.authors)} size={16} /> : list(it.data.brand).join(', ')}</div>
                    {track && <div className="mono truncate text-[10px] text-accent">♪ {track}</div>}
                  </Link>
                )
              })}
            </div>
          </section>
        )
      })}
      {!loading && q && total === 0 && <p className="mt-16 text-muted">Nada no arquivo com “{q}”. Tente o nome do artista, do autor ou da marca.</p>}
    </div>
  )
}
