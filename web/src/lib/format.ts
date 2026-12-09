export const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
const FULL = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** "2026-08-27" → "27/Ago/2026" */
export function fmtDate(iso?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${MONTHS[Number(m[2]) - 1] ?? m[2]}/${m[1]}` : ''
}

/** "2026-08" → "Ago/2026" (chart axes) */
export function fmtMonth(label: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(label)
  return m ? `${MONTHS[Number(m[2]) - 1] ?? m[2]}/${m[1]}` : label
}

/** "27/08/2026", "27/ago/2026", "27082026" → "2026-08-27" (null when not a real date) */
export function parseDate(text: string): string | null {
  const t = fold(text.trim())
  let d: string, mo: string, y: string
  const compact = /^(\d{2})(\d{2})(\d{4})$/.exec(t)
  if (compact) [, d, mo, y] = compact
  else {
    const p = t.split(/[/.\-\s]+/)
    if (p.length !== 3) return null
    ;[d, mo, y] = p
  }
  let month = Number(mo)
  if (Number.isNaN(month) || mo === '') {
    const i = FULL.findIndex((n) => n.startsWith(mo) && mo.length >= 3)
    if (i < 0) return null
    month = i + 1
  }
  let year = Number(y)
  if (y.length === 2) year += 2000
  const day = Number(d)
  const dt = new Date(year, month - 1, day)
  if (!day || !month || y.length < 2 || dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** "1.234,56" / "R$ 12,5" / "12.5" → 1234.56 (null when invalid) */
export function parseBRL(text: string): number | null {
  let t = text.replace(/R\$|\s/g, '')
  if (!t) return null
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** 1234.5 → "1.234,50" (no currency symbol) */
export const fmtBRLInput = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "2026-08-27" → "27/08/2026" (editing form) */
export function numericDate(iso?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

export const brlShort = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
