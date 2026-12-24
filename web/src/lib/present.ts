// Pages of the presentation mode: what each collection shows, computed from its items.
import type { Item } from './api'
import { buildSeries, dateShort, list, money, moneyShort, num, parseComic } from './data'

/** One item seen by the presentation: values to group/filter by and numbers to add up. */
export interface Rec {
  item: Item
  title: string
  by: string
  dims: Record<string, string[]>
  year?: number
  pages?: number
  value?: number
  /** registration date (or creation), for "most recent" ordering */
  added: string
}
export interface Filter { dim: string; val: string; label: string }
export interface Chart {
  title: string; dim: string; type: 'cols' | 'bars'; label: string
  /** add up `value` instead of counting items */
  sum?: boolean
  limit?: number
  order?: string[]
  byKey?: boolean
}
export interface Kpi { label: string; get: (rs: Rec[]) => [value: string, sub?: string] }
export type Extra =
  | { type: 'top'; title: string; field: 'value' | 'pages'; fmt: (n: number) => string }
  | { type: 'covers'; title: string }
  | { type: 'note'; title: string; note?: string; rows: { k: string; t: string; a: string; rec?: Rec }[] }
export type Strip =
  | { mode: 'covers'; title: string; sort: 'added' | 'year' | 'title' | 'value'; asc?: boolean }
  | { mode: 'groups'; title: string; dim: string; label: string }
export interface Page {
  name: string; kicker: string; title: string; desc: string
  kpis: Kpi[]; main?: Chart; side: Chart[]; extra?: Extra; strip?: Strip
}

// ── records ──
const year = (iso: unknown) => (typeof iso === 'string' && iso.length >= 4 ? iso.slice(0, 4) : '')
const one = (v: unknown) => (v == null || v === '' ? [] : [String(v)])
const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : undefined)

const PRICE: [number, string][] = [[30, '< 30'], [60, '30–59'], [100, '60–99'], [150, '100–149'], [200, '150–199'], [300, '200–299'], [Infinity, '300+']]
const SIZE: [number, string][] = [[100, '< 100'], [200, '100–199'], [300, '200–299'], [400, '300–399'], [600, '400–599'], [Infinity, '600+']]
const band = (v: number | undefined, bands: [number, string][]) => (v ? [bands.find(([lim]) => v < lim)![1]] : [])
const decade = (y: number | undefined) => (!y ? [] : [y < 1900 ? 'antes de 1900' : String(Math.floor(y / 10) * 10)])
const decadeLabel = (d: string) => (d === 'antes de 1900' ? '< 1900' : `${d.slice(2)}s`)

export function toRecs(col: string, items: Item[]): Rec[] {
  return items.map((item): Rec => {
    const d = item.data
    const value = n(d.price)
    const pages = n(d.pages)
    const added = String(d.purchase_date || item.created_at)
    const base = { item, title: String(d.title ?? ''), value, pages, added }
    if (col === 'vinyl') {
      const y = n(d.release_year)
      return { ...base, year: y, by: list(d.artists).join(', '), dims: {
        artist: list(d.artists), genre: list(d.genres), format: one(d.format), label: one(d.label), country: one(d.label_country), store: one(d.store),
        pressing: d.first_pressing == null ? [] : [d.first_pressing ? '1ª prensagem' : 'Reedição'],
        bought: one(year(d.purchase_date)), decade: decade(y), price: band(value, PRICE),
      } }
    }
    if (col === 'electronic') {
      return { ...base, year: n(Number(year(d.purchase_date))), by: [d.brand, d.type].filter(Boolean).join(' · '), dims: {
        brand: one(d.brand), type: one(d.type), category: one(d.category), store: one(d.store),
        owned: [d.owned === false ? 'Não tenho mais' : 'Tenho'], bought: one(year(d.purchase_date)), price: band(value, PRICE),
      } }
    }
    const y = n(d.year)
    const ref = col === 'comic' ? parseComic(base.title) : undefined
    return { ...base, year: y, by: list(d.authors).join(', '), dims: {
      author: list(d.authors), country: one(d.country), publisher: one(d.publisher), tag: list(d.tags), type: list(d.types), format: one(d.format),
      universe: one(d.universe), series: ref?.volume != null ? [ref.series] : [],
      read: [d.read === true ? (col === 'comic' ? 'Lida' : 'Lido') : col === 'comic' ? 'Não lida' : 'Não lido'],
      added: one(year(d.purchase_date)), decade: decade(y), size: band(pages, SIZE),
    } }
  })
}

export const applyFilter = (rs: Rec[], f: Filter | null) => (f ? rs.filter((r) => r.dims[f.dim]?.includes(f.val)) : rs)

/** Bars of a chart; the chart that owns the filter keeps showing every value. */
export function chartData(all: Rec[], filter: Filter | null, c: Chart) {
  const base = filter?.dim === c.dim ? all : applyFilter(all, filter)
  const m = new Map<string, number>()
  for (const r of base) for (const k of r.dims[c.dim] ?? []) m.set(k, (m.get(k) ?? 0) + (c.sum ? r.value ?? 0 : 1))
  const rows = [...m].map(([key, v]) => ({ key, v, label: c.dim === 'decade' ? decadeLabel(key) : key, text: c.sum ? moneyShort(v) : num(v) }))
  if (c.order) rows.sort((a, b) => c.order!.indexOf(a.key) - c.order!.indexOf(b.key))
  else if (c.byKey) rows.sort((a, b) => a.key.localeCompare(b.key, 'pt', { numeric: true }))
  else rows.sort((a, b) => b.v - a.v)
  return c.limit ? rows.slice(0, c.limit) : rows
}

// ── indicators ──
const sum = (rs: Rec[], k: 'value' | 'pages') => rs.reduce((a, r) => a + (r[k] ?? 0), 0)
const distinct = (rs: Rec[], dim: string) => new Set(rs.flatMap((r) => r.dims[dim] ?? [])).size
const count = (label: string): Kpi => ({ label, get: (rs) => [num(rs.length)] })
const uniq = (label: string, dim: string, sub?: string): Kpi => ({ label, get: (rs) => [num(distinct(rs, dim)), sub] })
const invested: Kpi = { label: 'Investido', get: (rs) => [moneyShort(sum(rs, 'value'))] }
const ticket = (sub?: string): Kpi => ({ label: 'Ticket médio', get: (rs) => {
  const priced = rs.filter((r) => r.value)
  return [priced.length ? money(sum(priced, 'value') / priced.length) : '—', sub]
} })
const share = (label: string, dim: string, val: string, sub: string): Kpi => ({ label, get: (rs) => {
  const hit = rs.filter((r) => r.dims[dim]?.includes(val)).length
  return [rs.length ? `${Math.round((hit / rs.length) * 100)}%` : '—', `${hit} de ${rs.length} ${sub}`]
} })
const extreme = (label: string, k: 'year' | 'pages' | 'value', pick: 'min' | 'max', fmt: (v: number) => string, sub?: string): Kpi => ({ label, get: (rs) => {
  const xs = rs.filter((r) => r[k])
  if (!xs.length) return ['—', sub]
  const best = xs.reduce((a, b) => ((pick === 'min' ? b[k]! < a[k]! : b[k]! > a[k]!) ? b : a))
  return [fmt(best[k]!), sub ?? best.title]
} })
const totalPages: Kpi = { label: 'Páginas', get: (rs) => [num(sum(rs, 'pages'))] }
const avgPages: Kpi = { label: 'Média', get: (rs) => {
  const xs = rs.filter((r) => r.pages)
  return [xs.length ? num(Math.round(sum(xs, 'pages') / xs.length)) : '—', 'páginas']
} }

// ── charts ──
const bars = (title: string, dim: string, label: string, limit?: number, more: Partial<Chart> = {}): Chart => ({ title, dim, label, limit, type: 'bars', ...more })
const cols = (title: string, dim: string, label: string, more: Partial<Chart> = {}): Chart => ({ title, dim, label, type: 'cols', byKey: true, ...more })
const bySize = cols('Extensão (páginas)', 'size', 'Extensão', { order: SIZE.map(([, l]) => l) })
const byDecade = (title: string) => cols(title, 'decade', 'Década')
const pages10 = (title: string): Extra => ({ type: 'top', title, field: 'pages', fmt: (v) => `${num(v)} p.` })

export interface PresentContext { wishlist?: number }

function vinyl(all: Rec[], ctx: PresentContext): Page[] {
  const discs = count('Discos')
  const firstShare = share('1ª prensagem', 'pressing', '1ª prensagem', 'originais')
  const waiting = all.filter((r) => !r.item.data.purchase_date)
  const gifts = all.filter((r) => r.item.data.price === 0).length
  return [
    { name: 'Visão geral', kicker: 'Discos de Vinil', title: 'A coleção', desc: 'Todos os discos catalogados. Clique em qualquer barra para filtrar a apresentação inteira.',
      kpis: [discs, invested, ticket('por disco'), firstShare], strip: { mode: 'covers', title: 'Discos no filtro · mais recentes', sort: 'added' },
      main: cols('Discos comprados por ano', 'bought', 'Ano de compra'), side: [bars('Gêneros', 'genre', 'Gênero', 7), bars('Formato', 'format', 'Formato', 4)] },
    { name: 'Décadas', kicker: 'Linha do tempo', title: 'Quando foram lançados', desc: 'O ano de lançamento de cada disco, por década.',
      kpis: [discs, uniq('Artistas', 'artist'), extreme('Mais antigo', 'year', 'min', String, 'ano de lançamento'), extreme('Mais recente', 'year', 'max', String, 'ano de lançamento')],
      strip: { mode: 'covers', title: 'Em ordem de lançamento', sort: 'year', asc: true }, main: byDecade('Lançamento por década'), side: [bars('Artistas mais presentes', 'artist', 'Artista', 8)] },
    { name: 'Capas', kicker: 'Galeria', title: 'Na parede', desc: 'As capas dos discos que entram no filtro atual.',
      kpis: [discs, uniq('Artistas', 'artist'), uniq('Selos', 'label'), invested], extra: { type: 'covers', title: 'Capas' },
      side: [bars('Gêneros', 'genre', 'Gênero', 6), byDecade('Década')] },
    { name: 'Top 10', kicker: 'Ranking', title: 'Os mais caros', desc: 'Os discos de maior valor pago. Filtre por faixa de preço ou gênero ao lado.',
      kpis: [discs, extreme('Mais caro', 'value', 'max', money), ticket(), invested], extra: { type: 'top', title: 'Top 10 por valor pago', field: 'value', fmt: money },
      side: [cols('Faixa de preço (R$)', 'price', 'Faixa', { order: PRICE.map(([, l]) => l) }), bars('Gêneros', 'genre', 'Gênero', 6)] },
    { name: 'Onde comprei', kicker: 'Garimpo', title: 'Lojas e sebos', desc: 'As lojas, os sebos e as pessoas por trás de cada disco.',
      kpis: [discs, uniq('Lojas', 'store'), invested, ticket()], strip: { mode: 'groups', title: 'Lojas', dim: 'store', label: 'Loja' },
      main: bars('Discos por loja', 'store', 'Loja', 8), side: [bars('Valor gasto por loja', 'store', 'Loja', 7, { sum: true })] },
    { name: 'Países e selos', kicker: 'Procedência', title: 'Selos e países', desc: 'Quem prensou os discos e de onde eles vêm.',
      kpis: [discs, uniq('Selos', 'label'), uniq('Países', 'country', 'do selo'), firstShare], strip: { mode: 'groups', title: 'Selos', dim: 'label', label: 'Selo' },
      main: bars('Selos', 'label', 'Selo', 8), side: [bars('País do selo', 'country', 'País', 4), bars('Prensagem', 'pressing', 'Prensagem')] },
    { name: 'A caminho', kicker: 'Esperando chegar', title: 'A caminho e presentes', desc: 'O que já foi comprado ou ganhado e ainda não chegou, e a lista de desejos.',
      kpis: [
        { label: 'A caminho', get: () => [num(waiting.length)] },
        { label: 'Lista de desejos', get: () => [ctx.wishlist == null ? '—' : num(ctx.wishlist), 'discos'] },
        { label: 'Presentes', get: () => [num(gifts)] },
        { label: 'Na coleção', get: () => [num(all.length - waiting.length), 'discos'] },
      ], side: [],
      extra: { type: 'note', title: 'Esperando chegar', note: waiting.length ? undefined : 'Nada a caminho no momento.',
        rows: waiting.map((r) => ({ k: r.item.data.price === 0 ? 'A caminho · presente' : 'A caminho', t: r.title, a: r.by, rec: r })) } },
  ]
}

function book(): Page[] {
  const books = count('Livros')
  const read = share('Lidos', 'read', 'Lido', 'lidos')
  return [
    { name: 'Visão geral', kicker: 'Livros', title: 'A biblioteca', desc: 'Todos os livros catalogados. Clique numa barra para filtrar.',
      kpis: [books, read, totalPages, uniq('Autores', 'author')], strip: { mode: 'covers', title: 'Livros no filtro · mais recentes', sort: 'added' },
      main: cols('Cadastrados por ano', 'added', 'Cadastro'), side: [bars('Tipos', 'type', 'Tipo', 6), bars('Leitura', 'read', 'Leitura')] },
    { name: 'Leitura', kicker: 'Fila de leitura', title: 'O que já li', desc: 'Leitura por tag e por tamanho. Clique em “Não lido” para ver a fila.',
      kpis: [books, read, totalPages, avgPages], strip: { mode: 'covers', title: 'Livros no filtro · A–Z', sort: 'title', asc: true },
      main: bars('Tags', 'tag', 'Tag', 8), side: [bars('Leitura', 'read', 'Leitura'), bySize] },
    { name: 'Épocas', kicker: 'Linha do tempo', title: 'Quando foram publicados', desc: 'Ano de publicação registrado de cada livro, por década.',
      kpis: [books, extreme('Mais antigo', 'year', 'min', String, 'ano'), uniq('Editoras', 'publisher'), totalPages],
      strip: { mode: 'covers', title: 'Em ordem de publicação', sort: 'year', asc: true }, main: byDecade('Publicação por década'), side: [bars('Editoras', 'publisher', 'Editora', 8)] },
    { name: 'Autores', kicker: 'Quem escreveu', title: 'Autores', desc: 'Quem mais aparece na estante e de onde vêm.',
      kpis: [books, uniq('Autores', 'author'), uniq('Países', 'country'), read], strip: { mode: 'groups', title: 'Autores', dim: 'author', label: 'Autor' },
      main: bars('Autores com mais livros', 'author', 'Autor', 8), side: [bars('Países', 'country', 'País', 8)] },
    { name: 'Editoras', kicker: 'Edição', title: 'Editoras e formatos', desc: 'Quem publicou e em que formato.',
      kpis: [books, uniq('Editoras', 'publisher'), uniq('Tipos', 'type'), read], strip: { mode: 'groups', title: 'Editoras', dim: 'publisher', label: 'Editora' },
      main: bars('Editoras', 'publisher', 'Editora', 8), side: [bars('Formato', 'format', 'Formato', 4), bars('Tipos', 'type', 'Tipo', 6)] },
    { name: 'Mais longos', kicker: 'Ranking', title: 'Os mais longos', desc: 'Os 10 maiores livros do filtro atual, em páginas.',
      kpis: [books, extreme('Maior', 'pages', 'max', num, 'páginas'), avgPages, totalPages], extra: pages10('Top 10 por número de páginas'),
      side: [bars('Leitura', 'read', 'Leitura'), bars('Tags', 'tag', 'Tag', 6)] },
  ]
}

function comic(all: Rec[]): Page[] {
  const issues = count('Edições')
  const read = share('Lidas', 'read', 'Lida', 'lidas')
  const series = buildSeries(all.map((r) => r.item))
  const gaps = series.flatMap((s) => s.missing.map((v) => ({ k: 'Falta', t: `${s.name} · Vol. ${v}`, a: [s.publisher, `${s.volumes.length} de ${s.max}`].filter(Boolean).join(' · ') })))
  return [
    { name: 'Visão geral', kicker: 'Quadrinhos', title: 'A gibiteca', desc: 'Todas as edições. Clique numa barra para filtrar.',
      kpis: [issues, read, totalPages, uniq('Roteiristas', 'author')], strip: { mode: 'covers', title: 'Em ordem de publicação', sort: 'year', asc: true },
      main: byDecade('Publicação por década'), side: [bars('Selos e tags', 'tag', 'Tag', 7), bars('Leitura', 'read', 'Leitura')] },
    { name: 'Séries', kicker: 'Coleções', title: 'Séries', desc: 'As séries numeradas e as lacunas que faltam completar.',
      kpis: [issues, uniq('Séries', 'series', 'numeradas'), { label: 'Faltando', get: () => [num(gaps.length), 'edições'] }, read],
      strip: { mode: 'groups', title: 'Séries', dim: 'series', label: 'Série' }, main: bars('Edições por série', 'series', 'Série', 8),
      extra: { type: 'note', title: 'Lacunas', note: gaps.length > 8 ? `Mostrando 8 de ${gaps.length}. Detectadas pela numeração dos volumes.` : 'Detectadas pela numeração dos volumes cadastrados.', rows: gaps.slice(0, 8) },
      side: [bars('Leitura', 'read', 'Leitura')] },
    { name: 'Universos', kicker: 'Cronologia', title: 'Universos', desc: 'Clique para ver só um universo.',
      kpis: [issues, uniq('Universos', 'universe'), uniq('Editoras', 'publisher'), read], strip: { mode: 'groups', title: 'Universos', dim: 'universe', label: 'Universo' },
      main: bars('Edições por universo', 'universe', 'Universo', 8), side: [bars('Editoras', 'publisher', 'Editora', 6)] },
    { name: 'Roteiristas', kicker: 'Autoria', title: 'Roteiristas', desc: 'Quem escreveu e de onde vêm.',
      kpis: [issues, uniq('Roteiristas', 'author'), uniq('Países', 'country'), totalPages], strip: { mode: 'groups', title: 'Roteiristas', dim: 'author', label: 'Roteirista' },
      main: bars('Roteiristas com mais edições', 'author', 'Roteirista', 8), side: [bars('País', 'country', 'País', 8)] },
    { name: 'Mais longas', kicker: 'Ranking', title: 'As mais longas', desc: 'As 10 maiores edições do filtro atual.',
      kpis: [issues, extreme('Maior', 'pages', 'max', num, 'páginas'), avgPages, totalPages], extra: pages10('Top 10 por páginas'),
      side: [bySize, bars('Universos', 'universe', 'Universo', 6)] },
  ]
}

function electronic(all: Rec[]): Page[] {
  const items = count('Itens')
  const newest = [...all].filter((r) => r.item.data.purchase_date).sort((a, b) => b.added.localeCompare(a.added))[0]
  const owned = share('Ainda comigo', 'owned', 'Tenho', 'itens')
  return [
    { name: 'Visão geral', kicker: 'Eletrônicos', title: 'O inventário', desc: 'O registro de equipamentos. Clique numa barra para filtrar.',
      kpis: [items, invested, ticket(), { label: 'Mais recente', get: () => [newest ? dateShort(newest.added).slice(3) : '—', newest?.title] }],
      main: cols('Compras por ano', 'bought', 'Ano'), side: [bars('Categoria', 'category', 'Categoria', 4), bars('Posse', 'owned', 'Posse')],
      strip: { mode: 'covers', title: 'Itens no filtro · mais recentes', sort: 'added' } },
    { name: 'Marcas e tipos', kicker: 'Fabricantes', title: 'Marcas e tipos', desc: 'Quem fabricou e o que é.',
      kpis: [items, uniq('Marcas', 'brand'), uniq('Tipos', 'type'), owned], main: bars('Marcas', 'brand', 'Marca', 8), side: [bars('Tipos', 'type', 'Tipo', 9)],
      strip: { mode: 'groups', title: 'Marcas', dim: 'brand', label: 'Marca' } },
    { name: 'Valor', kicker: 'Investimento', title: 'Para onde foi o dinheiro', desc: 'Quanto foi gasto, quando e em quê.',
      kpis: [invested, extreme('Mais caro', 'value', 'max', money), extreme('Mais barato', 'value', 'min', money), ticket()],
      main: cols('Gasto por ano', 'bought', 'Ano', { sum: true }), side: [bars('Gasto por categoria', 'category', 'Categoria', 6, { sum: true })],
      extra: { type: 'top', title: 'Os mais caros', field: 'value', fmt: money } },
  ]
}

export const presentations: Record<string, (all: Rec[], ctx: PresentContext) => Page[]> = { vinyl, book, comic, electronic }
