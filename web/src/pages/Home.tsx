import { useMemo, useState } from 'react'
import { ColIcon } from '../components/brand'
import { Link } from 'react-router-dom'
import { useQueries, useQuery } from '@tanstack/react-query'
import { api, type Item } from '../lib/api'
import { meta } from '../lib/meta'
import { CLOTH, buildSeries, dateShort, first, hash, list, money, monthYear, num, useAll, useRegistry } from '../lib/data'
import { ComicCover, Img, SectionHead, Sleeve } from '../components/ui'
import { Dots, Who, WhoList } from '../components/Who'

const KIND: Record<string, string> = { vinyl: 'Disco', book: 'Livro', comic: 'Quadrinho', electronic: 'Eletrônico' }
const pick = <T,>(xs: T[], seed: number) => (xs.length ? xs[seed % xs.length] : undefined)
const byRecent = (a: Item, b: Item) => String(b.data.purchase_date ?? '').localeCompare(String(a.data.purchase_date ?? '')) || b.created_at.localeCompare(a.created_at)

function Tile({ col, count, caption, title, text, children, className = '' }: { col: string; count: string; caption: string; title: string; text: string; children: React.ReactNode; className?: string }) {
  return (
    <Link to={`/c/${col}`} data-collection={col} className={`group block border-t border-line pt-5 ${className}`} style={{ color: 'inherit' }}>
      <div className="flex items-baseline justify-between">
        <span className="eyebrow" style={{ color: meta[col].accent }}>{meta[col].eyebrow}</span>
        <span className="meta text-[12px]">{count}</span>
      </div>
      <div className="mt-6 flex h-[260px] items-end">{children}</div>
      <p className="meta mt-4">{caption}</p>
      <div className="mt-5 flex items-center justify-between gap-6">
        <div className="flex min-w-0 items-center gap-3.5 transition group-hover:translate-x-1">
          <ColIcon col={col} size={34} />
          <h3 className="serif text-[40px] font-medium leading-none">{title}</h3>
        </div>
        <span aria-hidden className="mono transition group-hover:translate-x-1" style={{ color: meta[col].accent }}>→</span>
      </div>
      <p className="mt-3 max-w-[440px] text-[14px] text-muted" style={{ color: '#A8A193' }}>{text}</p>
    </Link>
  )
}

export default function Home() {
  const { data: ov } = useQuery({ queryKey: ['overview'], queryFn: api.overview })
  const stats = useQueries({ queries: ['vinyl', 'book', 'comic', 'electronic'].map((c) => ({ queryKey: ['stats', c], queryFn: () => api.stats(c) })) })
  const [sv, sb, sc, se] = stats.map((s) => s.data)
  const { data: vinyl } = useAll('vinyl')
  const { data: books } = useAll('book')
  const { data: comics } = useAll('comic')
  const { data: devices } = useAll('electronic')
  const regE = useRegistry('electronic')
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6))

  const count = (k: string) => ov?.collections.find((c) => c.key === k)
  const pages = useMemo(() => books?.items.reduce((s, b) => s + (Number(b.data.pages) || 0), 0) ?? 0, [books])
  const readOf = (s?: typeof sb) => s?.breakdowns.find((b) => b.kind === 'bool' && b.key.startsWith('read'))?.data.find((p) => p.label === 'Sim')?.count ?? 0
  const series = useMemo(() => buildSeries(comics?.items ?? []), [comics])
  const incomplete = series.filter((s) => s.missing.length > 0)
  const latestVinyl = useMemo(() => [...(vinyl?.items ?? [])].sort(byRecent).slice(0, 4), [vinyl])
  const recent = useMemo(() => [vinyl, books, comics, devices].flatMap((d) => d?.items ?? []).sort(byRecent).slice(0, 5), [vinyl, books, comics, devices])
  const lucky = pick((vinyl?.items ?? []).filter((v) => v.image), seed)
  const unread = (books?.items ?? []).filter((b) => b.data.read === false)
  const nextRead = pick(unread, seed >> 3)
  const valuable = useMemo(() => [...(devices?.items ?? [])].sort((a, b) => (Number(b.data.price) || 0) - (Number(a.data.price) || 0)).slice(0, 3), [devices])
  const spines = useMemo(() => (books?.items ?? []).filter((b) => b.data.pages).slice(0, 18), [books])
  const covers = series.slice(0, 2).map((s) => s.items[s.items.length - 1])

  const since = [
    sv?.first_purchase && `discos desde ${monthYear(sv.first_purchase)}`,
    sb?.first_purchase && `livros desde ${monthYear(sb.first_purchase)}`,
    se?.first_purchase && `eletrônicos desde ${monthYear(se.first_purchase)}`,
  ].filter(Boolean).join(', ')
  const today = dateShort(new Date().toLocaleDateString('sv'))

  return (
    <div className="rise">
      {/* ── hero ── */}
      <section className="grid gap-14 pb-16 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="eyebrow">Collection Archive &amp; Library Manager</div>
          <h1 className="serif mt-8 text-[clamp(84px,11vw,150px)] font-normal leading-[.82]">Arquivo<br /><em className="font-normal">pessoal</em></h1>
          <p className="mt-8 max-w-[520px] text-[17px] text-muted">
            {ov ? `${num(ov.total)} peças em quatro coleções.` : 'Abrindo o arquivo…'} {since && since.charAt(0).toUpperCase() + since.slice(1) + '.'}
          </p>
        </div>
        <aside className="self-end lg:col-span-5">
          <div className="flex justify-between border-b border-ink pb-2.5"><span className="label">Ficha do acervo</span><span className="label">{today}</span></div>
          {[
            ['vinyl', 'Discos', count('vinyl')?.spent ? money(count('vinyl')!.spent) : ''],
            ['book', 'Livros', pages ? `${num(pages)} páginas` : ''],
            ['comic', 'Quadrinhos', sc ? `${readOf(sc)} lidos` : ''],
            ['electronic', 'Eletrônicos', count('electronic')?.spent ? money(count('electronic')!.spent) : ''],
          ].map(([k, label, extra]) => (
            <Link key={k} to={`/c/${k}`} className="group flex items-baseline gap-4 border-b border-line py-3.5">
              <span className="flex-1 text-[15px] transition group-hover:translate-x-1">{label}</span>
              <span className="mono text-[12px] text-muted">{extra}</span>
              <span className="serif w-16 text-right text-[30px] leading-none">{count(k)?.count ?? '—'}</span>
            </Link>
          ))}
          <div className="flex justify-between pt-3"><span className="mono text-[12px] text-muted">Total investido</span><span className="mono text-[12px]">{ov ? money(ov.spent) : '—'}</span></div>
        </aside>
      </section>

      {/* ── collections ── */}
      <SectionHead n="01" title="Coleções" aside="4 acervos" />
      <div className="grid gap-x-10 gap-y-14 lg:grid-cols-2">
        <Tile col="vinyl" count={`${count('vinyl')?.count ?? '—'} discos`} caption={`Na imagem: as ${latestVinyl.length} últimas aquisições`} title="Discos de Vinil"
          text="Galeria de capas, caixotes para garimpar e um catálogo técnico com selo, prensagem e procedência.">
          <div className="relative h-[230px] w-full">
            {latestVinyl.map((v, i) => (
              <div key={v.id} className="absolute bottom-0 w-[42%] max-w-[210px] shadow-[0_20px_30px_-12px_rgba(0,0,0,.8)] transition duration-300 group-hover:-translate-y-1"
                style={{ left: `${i * 14}%`, transform: `rotate(${[-4, 3, -1, 5][i]}deg)`, zIndex: i }}>
                <Sleeve item={v} />
              </div>
            ))}
          </div>
        </Tile>
        <Tile col="book" count={`${count('book')?.count ?? '—'} livros`} caption="Na imagem: lombadas da estante, largura pelo nº de páginas" title="Livros"
          text="A estante por lombadas, agrupada por autor, gênero ou tag, com o estado de leitura de cada volume.">
          <div className="flex h-[200px] w-full items-end gap-px overflow-hidden border-b-[6px] border-[#2a2b25]">
            {spines.map((b) => {
              const t = String(b.data.title)
              return <span key={b.id} className="relative block shrink-0 border-l border-white/10 transition duration-300 group-hover:-translate-y-1"
                style={{ width: Math.round(Math.min(34, Math.max(14, 10 + (Number(b.data.pages) || 200) / 30))), height: 120 + (hash(t + 'h') % 64), background: CLOTH[hash(t) % CLOTH.length] }}>
                {b.data.read === true && <i className="absolute inset-x-0 top-2.5 h-[3px] bg-[#E9DFC8] opacity-85" />}
              </span>
            })}
          </div>
        </Tile>
        <Tile col="comic" count={`${count('comic')?.count ?? '—'} edições`} caption={`Na imagem: as séries ${covers.map((c) => first(c.data.title).split(/[|:]/)[0].trim()).join(' e ')}`} title="Quadrinhos"
          text="Capas como galeria de arte, séries em sequência e as edições que ainda faltam.">
          <div className="flex items-end gap-4">
            {covers.map((c, i) => <div key={c.id} className="w-[150px] transition group-hover:-translate-y-1" style={{ transform: `rotate(${i ? 2 : -2}deg)` }}><ComicCover item={c} /></div>)}
          </div>
        </Tile>
        <Tile col="electronic" count={`${count('electronic')?.count ?? '—'} itens`} caption="Na imagem: etiquetas de patrimônio dos 3 itens mais valiosos" title="Eletrônicos"
          text="Registro de equipamentos com fabricante, garantia, especificações e procedência.">
          <div className="w-full space-y-3">
            {valuable.map((d, i) => (
              <div key={d.id} className="flex items-center gap-5 bg-[#E3E6E8] px-4 py-3 text-[#141719] transition group-hover:translate-x-1" style={{ marginLeft: i * 18, marginRight: (2 - i) * 18 }}>
                <span className="mono text-[15px]">E-{String(regE.get(d.id) ?? 0).padStart(3, '0')}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[15px]">{d.data.title}</span><span className="mono text-[10px] opacity-70">{d.data.brand} · {d.data.category ?? d.data.type}</span></span>
                <span className="mono text-[13px]">{d.data.price ? money(Number(d.data.price)).replace(',00', '') : ''}</span>
              </div>
            ))}
          </div>
        </Tile>
      </div>

      {/* ── latest + sidebar ── */}
      <SectionHead n="02" title="Chegaram por último" aside="todas as coleções" className="mt-24" />
      <div className="grid gap-10 lg:grid-cols-12">
        <ul className="lg:col-span-7">
          {recent.map((it) => (
            <li key={it.id}>
              <Link to={`/c/${it.collection}/item/${it.id}`} className="group grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-5 border-b border-line py-4 sm:grid-cols-[64px_minmax(0,1fr)_110px_110px]">
                <div className="size-16 overflow-hidden border border-line bg-surface">
                  {it.image ? <Img item={it} className="size-full" /> : <span className="meta grid size-full place-items-center">{KIND[it.collection]?.slice(0, 1)}</span>}
                </div>
                <div className="min-w-0">
                  <div className="serif truncate text-[24px] leading-tight transition group-hover:translate-x-1">{it.data.title}</div>
                  <div className="truncate text-[13px] text-muted">{it.data.artists ? <WhoList kind="artists" names={list(it.data.artists)} /> : it.data.authors ? <WhoList kind="authors" names={list(it.data.authors)} /> : list(it.data.brand).join(', ')}</div>
                </div>
                <span className="label hidden sm:block" style={{ color: meta[it.collection]?.accent }}>{KIND[it.collection]}</span>
                <span className="mono text-right text-[12px] text-muted">{dateShort(it.data.purchase_date)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="space-y-8 lg:col-span-5">
          {lucky && (
            <div className="border border-line p-6" data-collection="vinyl" style={{ background: 'transparent' }}>
              <div className="eyebrow">Tirado ao acaso</div>
              <Link to={`/c/vinyl/item/${lucky.id}`} className="mt-4 grid grid-cols-[132px_1fr] gap-5">
                <Sleeve item={lucky} />
                <div className="min-w-0">
                  <div className="serif text-[30px] leading-none">{lucky.data.title}</div>
                  <div className="mt-1 text-[14px] text-muted"><WhoList kind="artists" names={list(lucky.data.artists)} size={22} /></div>
                  <div className="mono mt-4 space-y-1 text-[11px] text-muted">
                    <div><Dots parts={[lucky.data.release_year as number, lucky.data.label && <Who kind="labels" name={String(lucky.data.label)} size={16} />]} /></div>
                    <div>{list(lucky.data.genres).join(' · ')}</div>
                    <div>{lucky.data.store && <Who kind="stores" name={String(lucky.data.store)} size={16} />}</div>
                  </div>
                </div>
              </Link>
              <div className="mt-6 flex gap-6">
                <Link to="/c/vinyl/crate" className="link">Garimpar outro nos caixotes →</Link>
                <button className="link" onClick={() => setSeed(Math.floor(Math.random() * 1e6))}>Tirar outro</button>
              </div>
            </div>
          )}
          {nextRead && (
            <div className="border border-line p-6" data-collection="book" style={{ background: 'transparent' }}>
              <div className="eyebrow" style={{ color: '#A8A193' }}>Na estante, sem ler</div>
              <p className="serif mt-4 text-[26px] leading-tight">
                {unread.length} livros esperando. Talvez <em>{nextRead.data.title}</em>{first(nextRead.data.authors) && <>, de <Who kind="authors" name={first(nextRead.data.authors)} size={22} /></>}?
              </p>
              <Link to={`/c/book/item/${nextRead.id}`} className="link mt-5 inline-block" style={{ color: '#A8A193' }}>Abrir a ficha →</Link>
            </div>
          )}
          {incomplete.length > 0 && (
            <div className="border border-line p-6">
              <div className="eyebrow" style={{ color: meta.comic.accent }}>Séries incompletas</div>
              <ul className="mt-3">
                {incomplete.slice(0, 5).map((s) => (
                  <li key={s.name}>
                    <Link to={`/c/comic/series?s=${encodeURIComponent(s.name)}`} className="flex items-baseline justify-between gap-4 border-b border-line py-3 last:border-0">
                      <span className="truncate text-[15px]">{s.name}{s.publisher && ` · ${s.publisher}`}</span>
                      <span className="mono shrink-0 text-[11px] text-muted">falta Vol. {s.missing.join(', ')}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
