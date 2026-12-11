import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, boxes, type Box, type Item } from './api'
import { CLOTH, first, hash, list } from './data'

// ── Reading state: "read" and "reading" are two flags; the UI shows one of three states.
export type Status = 'want' | 'reading' | 'read'
export const STATUSES: [Status, string][] = [['want', 'Quero ler'], ['reading', 'Lendo'], ['read', 'Lido']]
export const statusOf = (it: Item): Status => (it.data.read === true ? 'read' : it.data.reading === true ? 'reading' : 'want')

export function refreshBooks(qc: QueryClient) {
  for (const k of [['items', 'book'], ['item', 'book'], ['boxes'], ['stats', 'book'], ['schema', 'book'], ['overview'], ['collections'], ['authors']]) {
    qc.invalidateQueries({ queryKey: k })
  }
}

/** Changes some attributes of a book (the API replaces the whole record). */
export function usePatchBook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ it, data }: { it: Item; data: Record<string, unknown> }) => api.update('book', it.id, { ...it.data, ...data }),
    onSuccess: (saved) => {
      qc.setQueriesData<{ items: Item[]; total: number } | undefined>({ queryKey: ['items', 'book'] },
        (d) => (d && Array.isArray(d.items) ? { ...d, items: d.items.map((x) => (x.id === saved.id ? saved : x)) } : d))
      qc.setQueryData(['item', 'book', saved.id], saved)
      for (const k of ['stats', 'overview']) qc.invalidateQueries({ queryKey: [k] })
    },
  })
}
export const statusData = (s: Status) => ({ read: s === 'read', reading: s === 'reading' })

// ── Boxes
export const useBoxes = (enabled = true) => useQuery({ queryKey: ['boxes'], queryFn: boxes.list, enabled, staleTime: 60_000 })

const same = (a: unknown, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase()
export const booksIn = (items: Item[], name: string) => items.filter((b) => name && same(b.data.box, name))
  .sort((a, b) => (Number(a.data.box_position) || 999) - (Number(b.data.box_position) || 999))
export const boxFor = (all: Box[] | undefined, it: Item) => all?.find((b) => same(it.data.box, b.name))

export const pagesOf = (books: Item[]) => books.reduce((s, b) => s + (Number(b.data.pages) || 0), 0)
export const readIn = (books: Item[]) => books.filter((b) => b.data.read === true).length
export const boxAuthors = (box: Box | undefined, books: Item[]) => (box?.authors.length ? box.authors : [...new Set(books.flatMap((b) => list(b.data.authors)))])
export const boxPublisher = (box: Box, books: Item[]) => box.publisher || String(books[0]?.data.publisher ?? '')

export const cloth = (title: unknown) => CLOTH[hash(String(title ?? '')) % CLOTH.length]
/** Width of a drawn spine (on a 300px tall book). */
export const spineWidth = (it: Item) => Math.round(Math.min(46, Math.max(18, 14 + (Number(it.data.pages) || 220) / 28)))
export const boxWidth = (books: Item[]) => Math.min(170, Math.max(60, books.reduce((s, b) => s + spineWidth(b), 8)))
export const surname = (it: Item) => first(it.data.authors).split(/\s+/).pop() ?? ''
