import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Item } from './api'

/** Every item of a collection (the API caps a page at 1000 — plenty for a personal archive). */
export function useAll(col: string, enabled = true) {
  return useQuery({
    queryKey: ['items', col, 'all'],
    queryFn: () => api.items(col, new URLSearchParams({ per_page: '1000', sort: '-created_at' })),
    enabled: enabled && !!col,
    staleTime: 60_000,
  })
}

/** Registry number of each item: its position in the archive by purchase/registration date (oldest = 1). */
export function useRegistry(col: string, enabled = true) {
  const { data } = useAll(col, enabled)
  return useMemo(() => {
    const m = new Map<string, number>()
    if (!data) return m
    const key = (it: Item) => `${it.data.purchase_date || '9999'}|${it.created_at}`
    ;[...data.items].sort((a, b) => key(a).localeCompare(key(b))).forEach((it, i) => m.set(it.id, i + 1))
    return m
  }, [data])
}

const MON = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
/** "2026-12-07" → "07 dez 2026" */
export function dateShort(iso?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]} ${MON[Number(m[2]) - 1]} ${m[1]}` : ''
}
/** "2020-07-31" → "julho de 2020" */
const MONTH_FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export function monthYear(iso?: string | null): string {
  const m = /^(\d{4})-(\d{2})/.exec(iso ?? '')
  return m ? `${MONTH_FULL[Number(m[2]) - 1]} de ${m[1]}` : ''
}

export const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : [String(v)])
export const first = (v: unknown): string => list(v)[0] ?? ''
export const num = (n: number) => n.toLocaleString('pt-BR')
export const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const moneyShort = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

/** Stable small hash for deterministic placeholder colors. */
export function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

// ── Comics: series and volume number are read from the title ("Tex | Volume 10 | Terra Prometida",
// "Sandman Vol. 2", "X-Men: Inferno - Volume 3", "Sandman Prelúdio #1", "Incal | Vol. 1", "Mágico Vento Vol. 05: Cara de pedra").
export interface ComicRef { series: string; volume?: number; subtitle?: string }

export function parseComic(title: string): ComicRef {
  const t = title.trim()
  let m = /^(.*?)\s*\|\s*vol(?:ume)?\.?\s*(\d+)\s*(?:\|\s*(.*))?$/i.exec(t)
  if (m) {
    // "Novos X-Men: Imperial | Vol. 2" → series "Novos X-Men", subtitle "Imperial"
    const [head, ...rest] = m[1].split(':')
    return { series: head.trim(), volume: Number(m[2]), subtitle: m[3]?.trim() || rest.join(':').trim() || undefined }
  }
  m = /^(.*?)\s*\|\s*(.*?)\s*\|\s*vol(?:ume)?\.?\s*(\d+)$/i.exec(t)
  if (m) return { series: m[1].trim(), volume: Number(m[3]), subtitle: m[2]?.trim() || undefined }
  m = /^(.*?)[\s.,:-]*(?:\b(?:vol(?:ume)?\.?|parte)|#)\s*(\d+)\s*(?:[:\-–]\s*(.*))?$/i.exec(t)
  if (m && m[1].trim()) return { series: m[1].replace(/[\s.,:\-–]+$/, '').trim(), volume: Number(m[2]), subtitle: m[3]?.trim() || undefined }
  m = /^(.*?)\s*\|\s*(.*)$/.exec(t)
  if (m) return { series: m[1].trim(), subtitle: m[2].trim() }
  return { series: t }
}

export interface Series { name: string; publisher: string; items: (Item & { vol: number })[]; volumes: number[]; max: number; missing: number[]; read: number }

/** Groups numbered comics into series; gaps are detected from the numbering. */
export function buildSeries(items: Item[]): Series[] {
  const by = new Map<string, Series>()
  for (const it of items) {
    const ref = parseComic(String(it.data.title ?? ''))
    if (ref.volume == null) continue
    const k = ref.series.toLowerCase()
    let s = by.get(k)
    if (!s) by.set(k, (s = { name: ref.series, publisher: String(it.data.publisher ?? ''), items: [], volumes: [], max: 0, missing: [], read: 0 }))
    s.items.push({ ...it, vol: ref.volume })
  }
  const out: Series[] = []
  for (const s of by.values()) {
    if (s.items.length < 2 && s.items[0]?.vol === 1) continue // a lone "Vol. 1" is not a series yet
    s.items.sort((a, b) => a.vol - b.vol)
    s.volumes = [...new Set(s.items.map((i) => i.vol))]
    s.max = Math.max(...s.volumes)
    for (let v = 1; v <= s.max; v++) if (!s.volumes.includes(v)) s.missing.push(v)
    s.read = s.items.filter((i) => i.data.read === true).length
    out.push(s)
  }
  return out.sort((a, b) => b.missing.length - a.missing.length || b.items.length - a.items.length || a.name.localeCompare(b.name))
}

/** Pulp palette for typographic comic covers. */
export const PULP: [string, string][] = [
  ['#C4352A', '#E8B22E'], ['#2B4C7E', '#E8B22E'], ['#E8B22E', '#C4352A'], ['#1E1A14', '#E8B22E'], ['#3E6B4E', '#E3DCC8'],
  ['#C4352A', '#EBD9C2'], ['#ECE3CD', '#2B4C7E'], ['#6B3A6E', '#E8B22E'], ['#2B4C7E', '#C4352A'], ['#3E6B4E', '#E8B22E'],
]
/** Cloth colors of book spines. */
export const CLOTH = ['#7E684E', '#6F7C52', '#8C6A36', '#7A4A38', '#5E6B40', '#3C5252', '#8E7442', '#3E5470', '#9A4A37', '#6B4555', '#4E5A4A', '#5A4E3C']
