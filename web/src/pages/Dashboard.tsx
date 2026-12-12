import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, brl, type Collection, type Item, type Point, type PricedItem, type Stats } from '../lib/api'
import { fmtDate, fmtMonth } from '../lib/format'
import { buildSeries, list, moneyShort, num, useAll } from '../lib/data'
import { Bars, Empty, Loading, StatStrip } from '../components/ui'
import { Progress } from './Series'
import { booksIn, readIn, useBoxes } from '../lib/books'
import { registryOf } from '../components/Who'
import { hasValue, useItemsDialog } from '../components/ItemsDialog'

const tip = {
  contentStyle: { background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 0, fontSize: 12, fontFamily: 'IBM Plex Mono, monospace' },
  itemStyle: { color: 'var(--ink)' }, labelStyle: { color: 'var(--muted)' },
  cursor: { stroke: 'var(--line)' },
}
const axis = { stroke: 'var(--faint)', fontSize: 10, tickLine: false, axisLine: false, fontFamily: 'IBM Plex Mono, monospace' } as const

export function Panel({ title, aside, children, className = '' }: { title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`border border-line bg-surface p-6 ${className}`}>
      <div className="mb-5 flex items-baseline justify-between gap-4">
        <h3 className="label text-[10px] text-ink" style={{ color: 'var(--ink)' }}>{title}</h3>
        {aside && <span className="meta">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

/** Big-number card (kept for registry screens). */
export function Kpi({ label, value, items, onOpen }: { label: string; value: string; items?: PricedItem[]; onOpen?: (id: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 border border-line bg-surface p-5">
      <div className="min-w-0">
        <div className="label text-[10px]">{label}</div>
        <div className="serif mt-2 text-[36px] leading-none">{value}</div>
        {items?.length === 1 && <div className="mt-1 truncate text-[12px] text-muted" title={items[0].title}>{items[0].title}</div>}
      </div>
      {items && items.length > 0 && (
        <div className="flex shrink-0 -space-x-4">
          {items.map((it) => (
            <button key={it.id} title={it.title} onClick={() => onOpen?.(it.id)} className="ring-2 ring-surface transition hover:z-10 hover:scale-105">
              {it.image ? <img src={it.image} alt="" className="size-12 object-cover" referrerPolicy="no-referrer" /> : <div className="size-12 bg-surface-2" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const TONES = ['var(--accent)', '#A8A193', '#6b665c', '#4a4740', '#34322e']

export function Donut({ data }: { data: Point[]; accent?: string }) {
  const d = data.map((p) => ({ name: p.label, v: p.count }))
  return (
    <ResponsiveContainer width="100%" height={240}>
      <PieChart>
        <Pie data={d} dataKey="v" nameKey="name" innerRadius={58} outerRadius={86} paddingAngle={2} stroke="none"
          label={({ name, value }) => `${name}: ${value}`} style={{ fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}>
          {d.map((p, i) => <Cell key={p.name} fill={p.name === 'Não' ? '#4a4740' : TONES[i % TONES.length]} />)}
        </Pie>
        <Tooltip {...tip} />
      </PieChart>
    </ResponsiveContainer>
  )
}

/** Vertical bars with the value on top (plain divs). */
type Col = { label: string; value: number; items?: Item[] }
function Columns({ data, money, height = 120, label = (s: string) => s, onPick }: { data: Col[]; money?: boolean; height?: number; label?: (s: string) => string; onPick?: (d: Col) => void }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <div>
      <div className="flex items-end gap-2" style={{ height: height + 22 }}>
        {data.map((d) => (
          <button key={d.label} type="button" disabled={!onPick} onClick={() => onPick?.(d)} className={`group flex min-w-0 flex-1 flex-col items-center justify-end gap-1 ${onPick ? 'cursor-pointer' : 'cursor-default'}`} title={`${d.label}: ${money ? brl(d.value) : d.value}`}>
            <span className="mono truncate text-[10px] text-ink">{money ? (d.value === max ? brl(d.value).replace(/,\d\d$/, '') : '') : d.value}</span>
            <span className={`w-full bg-accent ${onPick ? 'transition group-hover:brightness-125' : ''}`} style={{ height: Math.max(2, (d.value / max) * height) }} />
          </button>
        ))}
      </div>
      <div className="mt-2 flex gap-2 border-t border-line pt-1.5">
        {data.map((d) => <span key={d.label} className="mono min-w-0 flex-1 truncate text-center text-[9px] text-faint">{label(d.label)}</span>)}
      </div>
    </div>
  )
}

function Growth({ data }: { data: Point[] }) {
  let acc = 0
  const d = data.map((p) => ({ name: fmtMonth(p.label), v: (acc += p.count) }))
  return (
    <ResponsiveContainer width="100%" height={230}>
      <AreaChart data={d} margin={{ left: -10, right: 8, top: 8 }}>
        <defs><linearGradient id="calm-growth" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity={0.28} /><stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="name" {...axis} minTickGap={40} />
        <YAxis {...axis} width={40} />
        <Tooltip {...tip} />
        <Area dataKey="v" stroke="var(--accent)" fill="url(#calm-growth)" strokeWidth={1.5} name="Acumulado" type="monotone" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

function AvgLine({ data }: { data: Point[] }) {
  const d = data.map((p) => ({ name: p.label, v: p.count ? Math.round((p.value ?? 0) / p.count) : 0 }))
  return (
    <ResponsiveContainer width="100%" height={150}>
      <AreaChart data={d} margin={{ left: -6, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="name" {...axis} />
        <YAxis {...axis} width={48} tickFormatter={(v) => moneyShort(Number(v))} />
        <Tooltip {...tip} formatter={(v) => brl(Number(v))} />
        <Area dataKey="v" stroke="var(--accent)" fill="var(--accent-soft)" strokeWidth={1.5} name="Ticket médio" dot={{ r: 2, fill: 'var(--accent)' }} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

/** Stacked one-line bar with legend (format, pressing, country…). */
function Stack({ title, data }: { title: string; data: Point[] }) {
  const total = data.reduce((s, p) => s + p.count, 0) || 1
  const top = data.slice(0, 3)
  const rest = data.slice(3).reduce((s, p) => s + p.count, 0)
  const parts = rest ? [...top, { label: 'Outros', count: rest }] : top
  return (
    <div>
      <div className="mb-2 text-[11px] text-muted">{title}</div>
      <div className="flex h-2.5 gap-px">{parts.map((p, i) => <span key={p.label} style={{ width: `${(p.count / total) * 100}%`, background: p.label === 'Não' ? '#4a4740' : TONES[i] }} />)}</div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
        {parts.map((p, i) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <span className="size-2" style={{ background: p.label === 'Não' ? '#4a4740' : TONES[i] }} />{p.label === 'Sim' ? 'Sim' : p.label}
            <span className="mono text-[10px] text-muted">{p.count} · {Math.round((p.count / total) * 100)}%</span>
          </span>
        ))}
      </div>
    </div>
  )
}

function Heatmap({ data }: { data: Point[] }) {
  const by = new Map(data.map((p) => [p.label, p.count]))
  const years = [...new Set(data.map((p) => p.label.slice(0, 4)))].sort()
  const max = Math.max(1, ...data.map((p) => p.count))
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-[3px]">
        <thead><tr><th />{'JFMAMJJASOND'.split('').map((m, i) => <th key={i} className="mono text-[9px] font-normal text-faint">{m}</th>)}<th /></tr></thead>
        <tbody>
          {years.map((y) => (
            <tr key={y}>
              <td className="mono pr-2 text-[10px] text-muted">{y}</td>
              {Array.from({ length: 12 }, (_, m) => {
                const c = by.get(`${y}-${String(m + 1).padStart(2, '0')}`) ?? 0
                return <td key={m} title={`${fmtMonth(`${y}-${String(m + 1).padStart(2, '0')}`)}: ${c}`} className="h-5 min-w-5"
                  style={{ background: c ? `color-mix(in srgb, var(--accent) ${Math.round(18 + (c / max) * 82)}%, var(--surface))` : 'var(--surface-2)' }} />
              })}
              <td className="mono pl-2 text-right text-[10px] text-muted">{data.filter((p) => p.label.startsWith(y)).reduce((s, p) => s + p.count, 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Ranking({ title, rows, col, value }: { title: string; rows: { id: string; title: string; sub?: string; image?: string; v: string }[]; col: string; value?: string }) {
  return (
    <Panel title={title} aside={value}>
      <ol>
        {rows.map((r, i) => (
          <li key={r.id}>
            <Link to={`/c/${col}/item/${r.id}`} className="grid grid-cols-[24px_40px_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-2.5 hover:text-accent">
              <span className="meta">{String(i + 1).padStart(2, '0')}</span>
              {r.image ? <img src={r.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-10 object-cover" /> : <span className="hatch size-10 border border-line" />}
              <span className="min-w-0"><span className="serif block truncate text-[17px] leading-tight">{r.title}</span>{r.sub && <span className="block truncate text-[11px] text-muted">{r.sub}</span>}</span>
              <span className="mono text-[12px]">{r.v}</span>
            </Link>
          </li>
        ))}
      </ol>
    </Panel>
  )
}

const bucket = (its: Item[], of: (i: Item) => number, edges: number[], fmt: (a: number, b?: number) => string): Col[] =>
  edges.map((e, i) => {
    const inside = its.filter((it) => { const x = of(it); return x > 0 && x >= e && (i === edges.length - 1 || x < edges[i + 1]) })
    return { label: fmt(e, edges[i + 1]), value: inside.length, items: inside }
  })

function BoxesPanel({ items }: { items: Item[] }) {
  const { data } = useBoxes()
  if (!data?.length) return null
  const rows = data.map((b) => ({ box: b, books: booksIn(items, b.name) }))
  const inside = rows.reduce((s, r) => s + r.books.length, 0)
  const read = rows.reduce((s, r) => s + readIn(r.books), 0)
  return (
    <Panel title="Boxes" aside={`${data.length} · ${inside} livros dentro · ${read} lidos`}>
      <ul>
        {rows.map(({ box, books }) => (
          <li key={box.id}>
            <Link to={`/c/book/box/${box.id}`} className="grid grid-cols-[minmax(0,1fr)_120px_48px] items-center gap-4 border-b border-line py-2.5 hover:text-accent">
              <span className="serif truncate text-[17px]">{box.name}</span>
              <span className="h-1.5 bg-surface-2"><span className="block h-full bg-accent" style={{ width: `${books.length ? (readIn(books) / books.length) * 100 : 0}%` }} /></span>
              <span className="mono text-right text-[11px] text-muted">{readIn(books)}/{books.length}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/c/book/boxes" className="link mt-3 inline-block">Ver todos →</Link>
    </Panel>
  )
}

function distinct(items: Item[], key: string) { return new Set(items.flatMap((i) => list(i.data[key]))).size }

export default function Dashboard({ schema }: { schema: Collection }) {
  const col = schema.key
  const { data: s } = useQuery({ queryKey: ['stats', col], queryFn: () => api.stats(col) })
  const { data: all } = useAll(col)
  const items = all?.items ?? []
  const dlg = useItemsDialog(col)
  const series = useMemo(() => (col === 'comic' ? buildSeries(items) : []), [items, col])
  if (!s) return <Loading />
  if (s.total === 0) return <Empty>Nenhum item ainda. Cadastre ou importe uma planilha em <Link className="link" to="/settings#transfer">Configurações → Importar</Link>.</Empty>

  const money = s.priced > 0
  const b = (k: string) => s.breakdowns.find((x) => x.key === k)
  const tops = s.breakdowns.filter((x) => x.kind === 'top' && !x.key.startsWith('status'))
  const stacks = s.breakdowns.filter((x) => x.kind === 'pie' || x.kind === 'bool')
  const decade = s.breakdowns.find((x) => x.kind === 'decade')
  const read = b('read:bool')?.data.find((p) => p.label === 'Sim')?.count ?? 0
  const pageOf = (i: Item) => Number(i.data.pages) || 0
  const priceOf = (i: Item) => Number(i.data.price) || 0
  const pages = items.map(pageOf).filter(Boolean)
  const pagesSum = pages.reduce((a, x) => a + x, 0)
  const prices = items.map(priceOf).filter((x) => x > 0)
  const decadeField = decade?.key.split(':')[0] ?? ''
  const inDecade = (label: string) => items.filter((i) => Math.floor(Number(i.data[decadeField]) / 10) * 10 === parseInt(label))
  const inYear = (label: string) => items.filter((i) => String(i.data.purchase_date ?? '').startsWith(label))
  const decadeCols = (rows: Point[]): Col[] => rows.map((p) => ({ label: p.label, value: p.count, items: inDecade(p.label) }))
  const openCol = (title: string) => (d: Col) => dlg.open(`${title} · ${d.label}`, d.items ?? [])
  const byYear = s.spend_by_year.map((p) => ({ label: p.label, value: p.count }))

  const strip: { label: string; value: React.ReactNode; hint?: React.ReactNode }[] = (() => {
    const oldest = [...items].filter((i) => i.data.release_year || i.data.year).sort((a, b2) => Number(a.data.release_year ?? a.data.year) - Number(b2.data.release_year ?? b2.data.year))[0]
    switch (col) {
      case 'vinyl': {
        const fp = b('first_pressing:bool')?.data
        const yes = fp?.find((p) => p.label === 'Sim')?.count ?? 0, tot = fp?.reduce((a, p) => a + p.count, 0) || 1
        return [
          { label: 'Discos', value: s.total, hint: s.pending ? `${s.pending} a caminho` : 'no arquivo' },
          { label: 'Investido', value: moneyShort(s.spent), hint: s.first_purchase && `desde ${fmtDate(s.first_purchase)}` },
          { label: 'Ticket médio', value: moneyShort(s.average), hint: `${s.priced} com valor` },
          { label: '1ª prensagem', value: `${Math.round((yes / tot) * 100)}%`, hint: `${yes} originais · ${tot - yes} reedições` },
          { label: 'Artistas', value: distinct(items, 'artists') || '—', hint: `${distinct(items, 'label')} selos · ${distinct(items, 'store')} lojas` },
          { label: 'Mais antigo', value: oldest?.data.release_year ?? '—', hint: oldest?.data.title },
        ]
      }
      case 'book': case 'comic': {
        const gaps = series.reduce((a, x) => a + x.missing.length, 0)
        const longest = [...items].sort((a, b2) => (Number(b2.data.pages) || 0) - (Number(a.data.pages) || 0))[0]
        return [
          { label: col === 'book' ? 'Livros' : 'Edições', value: s.total, hint: col === 'comic' ? `${series.length} séries numeradas` : `${distinct(items, 'tags')} tags` },
          { label: col === 'book' ? 'Lidos' : 'Lidas', value: `${Math.round((read / s.total) * 100)}%`, hint: `${read} lidos · ${s.total - read} ${col === 'book' ? 'por ler' : 'na pilha'}` },
          { label: 'Páginas', value: num(pagesSum), hint: pages.length ? `média ${Math.round(pagesSum / pages.length)} por volume` : '' },
          col === 'comic' ? { label: 'Faltando', value: gaps, hint: 'edições para completar séries' } : { label: 'Autores', value: distinct(items, 'authors'), hint: `${distinct(items, 'country')} países` },
          { label: 'Editoras', value: distinct(items, 'publisher'), hint: col === 'comic' ? `${distinct(items, 'authors')} roteiristas` : `${distinct(items, 'types')} tipos` },
          { label: 'Maior volume', value: longest?.data.pages ? `${num(Number(longest.data.pages))} p.` : '—', hint: longest?.data.title },
        ]
      }
      default: {
        const owned = items.filter((i) => i.data.owned !== false).length
        return [
          { label: 'Itens', value: s.total, hint: `${owned} em posse` },
          { label: 'Investido', value: moneyShort(s.spent), hint: s.first_purchase && `desde ${fmtDate(s.first_purchase)}` },
          { label: 'Ticket médio', value: moneyShort(s.average), hint: `${s.priced} com valor` },
          { label: 'Marcas', value: distinct(items, 'brand'), hint: `${distinct(items, 'type')} tipos` },
          { label: 'Categorias', value: distinct(items, 'category'), hint: list(b('category:top')?.data.map((p) => p.label)).slice(0, 3).join(' · ') },
          { label: 'Mais caro', value: s.most_expensive[0] ? moneyShort(s.most_expensive[0].price) : '—', hint: s.most_expensive[0]?.title },
        ]
      }
    }
  })()

  const sub = (id: string) => { const it = items.find((i) => i.id === id); return list(it?.data.artists ?? it?.data.authors ?? it?.data.brand).join(', ') }

  return (
    <div className="space-y-5">
      <StatStrip stats={strip} />
      {dlg.dialog}
      {col === 'book' && <BoxesPanel items={items} />}

      <div className="grid gap-5 lg:grid-cols-3">
        {byYear.length > 0 && <Panel title={`${col === 'electronic' ? 'Compras' : 'Cadastros'} por ano`}><Columns data={byYear.map((d) => ({ ...d, items: inYear(d.label) }))} onPick={openCol(col === 'electronic' ? 'Compras' : 'Cadastros')} /></Panel>}
        {money && s.spend_by_year.length > 0 && <Panel title="Gasto por ano" aside="valor pago, em reais"><Columns money data={s.spend_by_year.map((p) => ({ label: p.label, value: p.value ?? 0, items: inYear(p.label) }))} onPick={openCol('Gasto')} /></Panel>}
        {money && s.spend_by_year.length > 1 && <Panel title="Ticket médio por ano"><AvgLine data={s.spend_by_year} /></Panel>}
        {!money && pages.length > 0 && <Panel title="Extensão (páginas)"><Columns data={bucket(items, pageOf, [0, 100, 200, 300, 400, 600], (a, z) => (a === 0 ? '< 100' : z ? `${a}–${z - 1}` : `${a}+`))} onPick={openCol('Páginas')} /></Panel>}
        {!money && decade && <Panel title="Publicação original por década"><Columns data={decadeCols(decade.data.slice(-8))} label={(l) => l.replace(/^\d\d(\d0s)$/, '$1')} onPick={openCol('Década')} /></Panel>}
      </div>

      {col === 'comic' && series.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Panel title="Séries e lacunas" className="lg:col-span-2" aside={<span className="inline-flex gap-3"><span><span className="mr-1 inline-block size-2 bg-accent" />lido</span><span><span className="mr-1 inline-block size-2 bg-[#EDE4CF]" />na pilha</span><span><span className="mr-1 inline-block size-2 border border-dashed border-accent" />falta</span></span>}>
            <ul>
              {series.map((x) => (
                <li key={x.name}>
                  <Link to={`/c/comic/series?s=${encodeURIComponent(x.name)}`} className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)_56px_110px] items-center gap-4 border-b border-line py-2.5 hover:text-accent">
                    <span className="cond truncate text-[16px] font-extrabold uppercase">{x.name}</span>
                    <Progress s={x} total={x.max} h={7} />
                    <span className="mono text-right text-[11px] text-muted">{x.volumes.length}/{x.max}</span>
                    <span className={`mono text-right text-[10px] ${x.missing.length ? 'text-accent' : 'text-faint'}`}>{x.missing.length ? `falta Vol. ${x.missing.join(', ')}` : 'sem lacunas'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Leitura">
            <div className="flex items-baseline gap-3"><span className="anton text-[72px] leading-none">{read}</span><span className="mono text-[12px] text-muted">de {s.total} lidas</span></div>
            <div className="mt-4"><Stack title="" data={b('read:bool')?.data.map((p) => ({ ...p, label: p.label === 'Sim' ? 'Lidas' : 'Na pilha' })) ?? []} /></div>
            {b('publisher:top') && <div className="mt-8"><Stack title="Editoras" data={b('publisher:top')!.data} /></div>}
          </Panel>
        </div>
      )}

      {s.added_by_month.length > 1 && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Panel title="Crescimento da coleção" aside={`${s.total} ${schema.label.toLowerCase().includes('discos') ? 'discos' : 'itens'}`} className="lg:col-span-2"><Growth data={s.added_by_month} /></Panel>
          {stacks.length > 0 && (
            <Panel title="Composição">
              <div className="space-y-6">{stacks.slice(0, 4).map((x) => <Stack key={x.key} title={x.label.replace(/^Top \d+ · /, '')}
                data={x.key.startsWith('read') ? x.data.map((p) => ({ ...p, label: p.label === 'Sim' ? 'Lidos' : 'Por ler' })) : x.key.startsWith('owned') ? x.data.map((p) => ({ ...p, label: p.label === 'Sim' ? 'Tenho' : 'Não tenho mais' })) : x.data} />)}</div>
            </Panel>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        {s.added_by_month.length > 1 && <Panel title="Cadastros por mês" aside="cada célula = itens cadastrados no mês" className="lg:col-span-3"><Heatmap data={s.added_by_month} /></Panel>}
        {money && prices.length > 0 && (
          <Panel title="Faixa de preço" className="lg:col-span-2" aside="itens por faixa de valor pago (R$)">
            <Columns onPick={openCol('Preço')} data={bucket(items, priceOf, col === 'electronic' ? [0, 100, 250, 500, 1000, 2500] : [0, 30, 60, 100, 150, 200, 250, 300], (a, z) => (a === 0 ? `< ${z}` : z ? `${a}–${z - 1}` : `${a}+`))} />
          </Panel>
        )}
        {!money && stacks.length > 0 && s.added_by_month.length > 1 && (
          <Panel title="Por país" className="lg:col-span-2">
            <Bars data={(b('country:pie')?.data ?? stacks[0].data).map((p) => ({ label: p.label, value: p.count }))} labelWidth={110}
              onPick={(v) => { const f = b('country:pie') ? 'country' : stacks[0].key.split(':')[0]; dlg.open(v, items.filter((i) => hasValue(i, f, v)), `/c/${col}/gallery?f.${f}=${encodeURIComponent(v)}`) }} />
          </Panel>
        )}
      </div>

      {tops.length > 0 && (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {tops.map((x) => {
            const field = x.key.split(':')[0]
            return (
              <Panel key={x.key} title={x.label.replace(/^Top \d+ · /, '')}>
                <Bars data={x.data.map((p) => ({ label: p.label, value: p.count }))} labelWidth={150} registry={registryOf(field)}
                  onPick={(v) => dlg.open(v, items.filter((i) => hasValue(i, field, v)), `/c/${col}/gallery?f.${field}=${encodeURIComponent(v)}`)} />
              </Panel>
            )
          })}
          {money && decade && <Panel title="Lançamento por década"><Columns data={decadeCols(decade.data)} label={(l) => l.replace(/^\d\d(\d0s)$/, '$1')} onPick={openCol('Década')} /></Panel>}
          {s.by_store.length > 0 && !b('store:top') && <Panel title="Lojas · quantidade"><Bars data={s.by_store.map((p) => ({ label: p.label, value: p.count }))} labelWidth={150} registry="stores" onPick={(v) => dlg.open(v, items.filter((i) => hasValue(i, 'store', v)))} /></Panel>}
          {s.by_store.length > 0 && money && <Panel title="Lojas · valor gasto"><Bars data={[...s.by_store].sort((a, z) => (z.value ?? 0) - (a.value ?? 0)).slice(0, 10).map((p) => ({ label: p.label, value: p.value ?? 0 }))} format={(n) => moneyShort(n)} labelWidth={130} registry="stores" onPick={(v) => dlg.open(v, items.filter((i) => hasValue(i, 'store', v)))} /></Panel>}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {money && <Ranking col={col} title="Mais caros" rows={s.most_expensive.map((r) => ({ id: r.id, title: r.title, sub: sub(r.id), image: r.image, v: brl(r.price) }))} />}
        {money && <Ranking col={col} title="Mais baratos" rows={s.cheapest.map((r) => ({ id: r.id, title: r.title, sub: sub(r.id), image: r.image, v: brl(r.price) }))} />}
        {!money && pages.length > 0 && (
          <Ranking col={col} title="Mais longos" rows={[...items].sort((a, z) => (Number(z.data.pages) || 0) - (Number(a.data.pages) || 0)).slice(0, 6)
            .map((r) => ({ id: r.id, title: String(r.data.title), sub: list(r.data.authors).join(', '), image: r.image?.thumb, v: `${r.data.pages} p.` }))} />
        )}
        {!money && (
          <Ranking col={col} title="Chegaram por último" rows={s.newest.concat(
            [...items].sort((a, z) => String(z.data.purchase_date ?? '').localeCompare(String(a.data.purchase_date ?? ''))).slice(0, 6).filter((x) => !s.newest.some((n) => n.id === x.id))
              .map((x) => ({ id: x.id, title: String(x.data.title), price: 0, date: String(x.data.purchase_date ?? ''), image: x.image?.thumb }))).slice(0, 6)
            .map((r) => ({ id: r.id, title: r.title, sub: sub(r.id), image: r.image, v: fmtDate(r.date) }))} />
        )}
      </div>
    </div>
  )
}

export type { Stats }
