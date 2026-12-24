export type FieldType = 'text' | 'longtext' | 'number' | 'bool' | 'date' | 'multi' | 'url'

export interface Field {
  key: string
  label: string
  type: FieldType
  stats?: string[]
  list?: boolean
  filter?: boolean
  max?: number
  options?: string[]
  input?: 'select' | 'multiselect' | 'store' | 'label' | 'person' | 'box'
  strict?: boolean
  hidden?: boolean
  computed?: boolean
}
export interface Collection {
  key: string
  label: string
  singular: string
  primary: string
  currency: string
  fields: Field[]
  count?: number
  spent?: number
}
export interface Item {
  id: string
  collection: string
  data: Record<string, any>
  image: { url: string; thumb: string; cached: boolean; fallback?: string } | null
  spine?: string
  back?: string
  created_at: string
}
export interface Point { label: string; count: number; value?: number }
export interface Stats {
  total: number
  priced: number
  pending: number
  gifts: number
  oldest: PricedItem[]
  newest: PricedItem[]
  pending_items: PricedItem[]
  gift_items: PricedItem[]
  spent: number
  average: number
  cheapest: PricedItem[]
  most_expensive: PricedItem[]
  spend_by_year: Point[]
  added_by_month: Point[]
  by_store: Point[]
  first_purchase: string
  last_purchase: string
  breakdowns: { key: string; label: string; kind: string; data: Point[] }[]
}
export interface ImportResult {
  dry_run: boolean
  sheet?: string
  total: number
  created: number
  duplicates: number
  errors: { line: number; title?: string; error: string }[]
  mapped_columns: string[]
  missing_columns: string[]
  preview: Record<string, any>[]
}

async function req<T>(method: string, path: string, body?: BodyInit, json = false): Promise<T> {
  const res = await fetch(path, { method, body, headers: json ? { 'Content-Type': 'application/json' } : undefined })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try { msg = (await res.json()).error ?? msg } catch { /* ignore */ }
    throw new Error(msg)
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

export const api = {
  version: () => req<{ version: string }>('GET', '/api/v1/version'),
  collections: () => req<Collection[]>('GET', '/api/v1/collections'),
  schema: (c: string) => req<Collection>('GET', `/api/v1/${c}/schema`),
  stats: (c: string) => req<Stats>('GET', `/api/v1/${c}/stats`),
  overview: () => req<{ total: number; spent: number; collections: { key: string; label: string; count: number; spent: number }[] }>('GET', '/api/v1/stats/overview'),
  items: (c: string, params: URLSearchParams) =>
    req<{ items: Item[]; total: number }>('GET', `/api/v1/${c}/items?${params}`),
  get: (c: string, id: string) => req<Item>('GET', `/api/v1/${c}/items/${id}`),
  create: (c: string, data: object) => req<Item & { discogs?: SyncResult }>('POST', `/api/v1/${c}/items`, JSON.stringify(data), true),
  update: (c: string, id: string, data: object) => req<Item>('PUT', `/api/v1/${c}/items/${id}`, JSON.stringify(data), true),
  /** changes only the given fields; "" clears one */
  patch: (c: string, id: string, data: object) => req<Item>('PATCH', `/api/v1/${c}/items/${id}`, JSON.stringify(data), true),
  remove: (c: string, id: string) => req<void>('DELETE', `/api/v1/${c}/items/${id}`),
  uploadImage: (c: string, id: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<Item>('POST', `/api/v1/${c}/items/${id}/image`, fd)
  },
  cacheImage: (c: string, id: string, url = '') => req<Item>('POST', `/api/v1/${c}/items/${id}/image`, JSON.stringify({ url }), true),
  removeImage: (c: string, id: string) => req<void>('DELETE', `/api/v1/${c}/items/${id}/image`),
  /** photo of the spine or back cover of a book */
  uploadSide: (id: string, side: 'spine' | 'back', file: Blob) => {
    const fd = new FormData()
    fd.append('file', file, `${side}.jpg`)
    return req<Item>('PUT', `/api/v1/book/items/${id}/${side}`, fd)
  },
  removeSide: (id: string, side: 'spine' | 'back') => req<void>('DELETE', `/api/v1/book/items/${id}/${side}`),
  importFile: (c: string, file: File, dry: boolean) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<ImportResult>('POST', `/api/v1/${c}/import?dry_run=${dry}`, fd)
  },
  exportUrl: (c: string, format: string) => `/api/v1/${c}/export?format=${format}`,
}

export interface DiscogsStatus { configured: boolean; source: string; username?: string; error?: string }
export interface DiscogsResult { id: number; artist: string; title: string; year?: string; country?: string; format?: string; label?: string; thumb?: string }

export const discogs = {
  status: () => req<DiscogsStatus>('GET', '/api/v1/settings/discogs'),
  save: (token: string) => req<DiscogsStatus>('PUT', '/api/v1/settings/discogs', JSON.stringify({ token }), true),
  remove: () => req<void>('DELETE', '/api/v1/settings/discogs'),
  search: (artist: string, title: string) =>
    req<{ results: DiscogsResult[] }>('GET', `/api/v1/discogs/search?${new URLSearchParams({ artist, title })}`),
  wants: (page: number, q = '', refresh = false) => req<{ items: Want[]; page: number; pages: number; total: number }>('GET', `/api/v1/discogs/wants?${new URLSearchParams({ page: String(page), q, ...(refresh ? { refresh: '1' } : {}) })}`),
  removeWant: (id: number) => req<void>('DELETE', `/api/v1/discogs/wants/${id}`),
  release: (id: number) => req<{ data: Record<string, any> }>('GET', `/api/v1/discogs/releases/${id}`),
}

export interface PricedItem { id: string; title: string; price: number; date?: string; image?: string }
export interface SyncResult { collection?: string; wishlist?: string; error?: string }
export interface Shop { id: string; name: string; phone: string; address: string; city: string; state: string; instagram: string; kind: 'loja' | 'amigo'; owner: string; notes: string; image: string; items: number }
/** People registries: book authors and vinyl artists. */
export type PeopleKind = 'authors' | 'artists'
export interface PersonEntry { id: string; name: string; country: string; image: string; items: number }
export interface PersonFound { name: string; description?: string; country?: string; image_url?: string; image_source?: string; source_url?: string; source: string }
/** Which registry feeds a collection field (mirrors store.Authors / store.Artists). */
export const peopleKindOf = (collection: string, field: string): PeopleKind | undefined =>
  collection === 'book' && field === 'authors' ? 'authors' : collection === 'vinyl' && field === 'artists' ? 'artists' : undefined
export interface LabelEntry { id: string; name: string; country: string; image: string; items: number }
export const thumbOf = (path: string) => (path ? '/media/thumb/' + path.replace(/^.*\//, '').replace(/\.[^.]+$/, '') + '.jpg' : '')
export interface OptionEntry { value: string; count: number }
export interface ImportCounts { added: number; skipped: number }
export interface ListsImportResult { options: ImportCounts; stores: ImportCounts; labels: ImportCounts; authors: ImportCounts; artists: ImportCounts; warnings: string[] }
export interface Want { id: number; artist: string; title: string; year?: number; label?: string; format?: string; genres?: string[]; thumb?: string; added_at?: string }

const j = (o: object) => JSON.stringify(o)
export const registry = {
  stores: () => req<Shop[]>('GET', '/api/v1/registry/stores'),
  saveStore: (x: Partial<Shop>) => x.id ? req<Shop>('PUT', `/api/v1/registry/stores/${x.id}`, j(x), true) : req<Shop>('POST', '/api/v1/registry/stores', j(x), true),
  uploadImage: (table: 'stores' | 'labels' | PeopleKind, id: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<Shop & LabelEntry>('PUT', `/api/v1/registry/${table}/${id}/image`, fd)
  },
  storeImage: (id: string) => req<Shop>('POST', `/api/v1/registry/stores/${id}/image`),
  labelImage: (id: string) => req<LabelEntry>('POST', `/api/v1/registry/labels/${id}/image`),
  deleteStore: (id: string) => req<void>('DELETE', `/api/v1/registry/stores/${id}`),
  labels: () => req<LabelEntry[]>('GET', '/api/v1/registry/labels'),
  saveLabel: (x: Partial<LabelEntry>) => x.id ? req<LabelEntry>('PUT', `/api/v1/registry/labels/${x.id}`, j(x), true) : req<LabelEntry>('POST', '/api/v1/registry/labels', j(x), true),
  deleteLabel: (id: string) => req<void>('DELETE', `/api/v1/registry/labels/${id}`),
  people: (k: PeopleKind) => req<PersonEntry[]>('GET', `/api/v1/registry/${k}`),
  /** lookup: search photo/country on the internet in the background after creating */
  savePerson: (k: PeopleKind, x: Partial<PersonEntry> & { image_url?: string; lookup?: boolean }) =>
    x.id ? req<PersonEntry>('PUT', `/api/v1/registry/${k}/${x.id}`, j(x), true) : req<PersonEntry>('POST', `/api/v1/registry/${k}`, j(x), true),
  deletePerson: (k: PeopleKind, id: string) => req<void>('DELETE', `/api/v1/registry/${k}/${id}`),
  findPerson: (k: PeopleKind, name: string) => req<PersonFound>('GET', `/api/v1/registry/${k}/lookup?${new URLSearchParams({ name })}`),
  fetchPerson: (k: PeopleKind, id: string) => req<{ person: PersonEntry; found: PersonFound }>('POST', `/api/v1/registry/${k}/${id}/lookup`),
  options: (c: string, f: string) => req<OptionEntry[]>('GET', `/api/v1/registry/options/${c}/${f}`),
  addOption: (c: string, f: string, value: string) => req<OptionEntry>('POST', `/api/v1/registry/options/${c}/${f}`, j({ value }), true),
  deleteOption: (c: string, f: string, value: string) => req<void>('DELETE', `/api/v1/registry/options/${c}/${f}?${new URLSearchParams({ value })}`),
  renameOption: (c: string, f: string, from: string, to: string) =>
    req<{ value: string; items: number }>('PUT', `/api/v1/registry/options/${c}/${f}`, j({ from, to }), true),
  /** every pick list + registry as JSON (same format accepted by importLists / `calm options import`) */
  exportListsUrl: '/api/v1/registry/export',
  importLists: (json: string) => req<ListsImportResult>('POST', '/api/v1/registry/import', json, true),
}

export interface BookInfo { isbn: string; title?: string; subtitle?: string; authors?: string[]; publisher?: string; year?: number; pages?: number; synopsis?: string; cover_url?: string; cover_source?: string }
export type BoxSide = 'spine' | 'front' | 'back'
export interface Box {
  id: string; name: string; kind: 'box' | 'colecao' | 'estojo'; publisher: string; year: number; authors: string[]; notes: string
  spine?: string; front?: string; back?: string; created_at: string
}
export type BoxInput = Pick<Box, 'name' | 'kind' | 'publisher' | 'year' | 'authors' | 'notes'>

export const boxes = {
  list: () => req<Box[]>('GET', '/api/v1/registry/boxes'),
  save: (id: string | undefined, b: BoxInput) =>
    req<Box>(id ? 'PUT' : 'POST', `/api/v1/registry/boxes${id ? `/${id}` : ''}`, JSON.stringify(b), true),
  /** `books: true` also deletes the books; by default they stay, only ungrouped */
  remove: (id: string, books = false) => req<void>('DELETE', `/api/v1/registry/boxes/${id}${books ? '?books=delete' : ''}`),
  setBooks: (id: string, ids: string[]) => req<void>('PUT', `/api/v1/registry/boxes/${id}/books`, JSON.stringify({ ids }), true),
  upload: (id: string, side: BoxSide, file: Blob) => {
    const fd = new FormData()
    fd.append('file', file, `${side}.jpg`)
    return req<Box>('PUT', `/api/v1/registry/boxes/${id}/images/${side}`, fd)
  },
  removeImage: (id: string, side: BoxSide) => req<void>('DELETE', `/api/v1/registry/boxes/${id}/images/${side}`),
}

export const books = {
  isbn: (isbn: string, country: string) =>
    req<{ provider: string; book: BookInfo }>('GET', `/api/v1/isbn/${encodeURIComponent(isbn)}?${new URLSearchParams({ country })}`),
}

export const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export const apify = {
  status: () => req<{ configured: boolean }>('GET', '/api/v1/settings/apify'),
  save: (token: string) => req<{ configured: boolean }>('PUT', '/api/v1/settings/apify', JSON.stringify({ token }), true),
  remove: () => req<void>('DELETE', '/api/v1/settings/apify'),
}
