import { useState } from 'react'
import type { Item } from '../lib/api'
import { CLOTH, PULP, first, hash, list, parseComic } from '../lib/data'
import { Who, type Registry } from './Who'

/** Numbered editorial section header: fio + "01  Título ............ aside". */
export function SectionHead({ n, title, aside, className = '', cond }: { n?: string; title: React.ReactNode; aside?: React.ReactNode; className?: string; cond?: boolean }) {
  return (
    <div className={`mb-6 flex items-baseline justify-between gap-4 border-t border-ink pt-4 ${className}`}>
      <div className="flex min-w-0 items-baseline gap-4">
        {n && <span className="meta">{n}</span>}
        <h2 className={cond ? 'cond text-[30px] font-extrabold uppercase leading-none' : 'serif text-[30px] leading-none'}>{title}</h2>
      </div>
      {aside && <div className="meta shrink-0 text-right text-[12px]">{aside}</div>}
    </div>
  )
}

/** Catalog-card rows (dt/dd) with hairlines. */
export function Ficha({ rows, labelWidth = 130, dashed, boxed }: { rows: [string, React.ReactNode][]; labelWidth?: number; dashed?: boolean; boxed?: boolean }) {
  const shown = rows.filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false)
  if (boxed) {
    return (
      <dl className="border border-line">
        {shown.map(([k, v]) => (
          <div key={k} className="grid border-b border-line last:border-b-0" style={{ gridTemplateColumns: `${labelWidth}px minmax(0,1fr)` }}>
            <dt className="label border-r border-line bg-surface-2 px-3 py-3 text-[10px]">{k}</dt>
            <dd className="m-0 min-w-0 break-words px-3 py-2.5 text-sm">{v}</dd>
          </div>
        ))}
      </dl>
    )
  }
  return (
    <dl className="border-t border-ink">
      {shown.map(([k, v]) => (
        <div key={k} className={`grid items-baseline gap-4 border-b py-3 ${dashed ? 'border-dashed border-line' : 'border-line'}`} style={{ gridTemplateColumns: `${labelWidth}px minmax(0,1fr)` }}>
          <dt className="label text-[10px]">{k}</dt>
          <dd className="m-0 min-w-0 break-words text-sm">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Horizontal bars drawn with plain divs (label · bar · value). */
export function Bars({ data, max, color = 'var(--accent)', labelWidth = 150, format = String, onPick, track = true, registry, numbered = true}: {
  data: { label: string; value: number; extra?: string }[]; max?: number; color?: string; labelWidth?: number
  format?: (n: number) => string; onPick?: (label: string) => void; track?: boolean
  registry?: Registry // labels are registered names: show their photo
  numbered?: boolean // 01, 02… ranking numbers (on by default)
}) {
  const top = max ?? Math.max(1, ...data.map((d) => d.value))
  return (
    <ul className="space-y-2">
      {data.map((d, i) => (
        <li key={d.label} className="grid items-center gap-3 text-[13px]" style={{ gridTemplateColumns: `${numbered ? '22px ' : ''}${labelWidth}px minmax(0,1fr) auto` }}>
          {numbered && <span className="meta">{String(i + 1).padStart(2, '0')}</span>}
          {onPick ? <button className="truncate text-left hover:text-accent" onClick={() => onPick(d.label)} title={d.label}>{registry ? <Who kind={registry} name={d.label} size={20} /> : d.label}</button>
            : <span className="truncate" title={d.label}>{registry ? <Who kind={registry} name={d.label} size={20} /> : d.label}</span>}
          <span className={`block h-[6px] ${track ? 'bg-surface-2' : ''}`}><span className="block h-full" style={{ width: `${(d.value / top) * 100}%`, background: color }} /></span>
          <span className="mono w-14 text-right text-[11px] text-muted">{d.extra ?? format(d.value)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Image with remote fallback, or nothing. */
export function Img({ item, full, className = '', style, alt = '' }: { item: Item; full?: boolean; className?: string; style?: React.CSSProperties; alt?: string }) {
  const [broken, setBroken] = useState(false)
  if (!item.image || broken) return null
  const fb = item.image.fallback
  return (
    <img loading="lazy" src={full ? item.image.url : item.image.thumb} alt={alt} referrerPolicy="no-referrer" className={`object-cover ${className}`} style={style}
      onError={(e) => { if (fb && e.currentTarget.src !== fb) e.currentTarget.src = fb; else setBroken(true) }} />
  )
}

/** Square record sleeve: the cover, or a quiet placeholder with the title. */
export function Sleeve({ item, className = '', full, dim }: { item: Item; className?: string; full?: boolean; dim?: boolean }) {
  return (
    <div className={`relative aspect-square overflow-hidden bg-surface-2 ${className}`}>
      {item.image ? <Img item={item} full={full} className={`absolute inset-0 size-full ${dim ? 'opacity-45 grayscale' : ''}`} alt={String(item.data.title ?? '')} />
        : (
          <div className="hatch absolute inset-0 flex flex-col justify-between p-3">
            <span className="meta">sem capa</span>
            <span className="serif line-clamp-3 text-lg leading-tight text-muted">{String(item.data.title ?? '')}</span>
          </div>
        )}
    </div>
  )
}

/** Pulp comic cover: the photo, or a typographic placeholder (series, number seal, publisher). */
export function ComicCover({ item, className = '', big, seal = true }: { item: Item; className?: string; big?: boolean; seal?: boolean }) {
  const title = String(item.data.title ?? '')
  const ref = parseComic(title)
  const base = PULP[hash(ref.series.toLowerCase()) % PULP.length]
  const [bg, band] = ref.volume != null && ref.volume % 3 === 0 ? [base[1], base[0]] : base // vary the run like a real series
  const darkText = bg === '#E8B22E' || bg === '#ECE3CD'
  const pub = String(item.data.publisher ?? '')
  const year = item.data.year ? String(item.data.year) : ''
  const no = ref.volume != null ? String(ref.volume) : year ? `'${year.slice(2)}` : '1'
  const s = big ? 1.9 : 1
  const fit = ref.series.length <= 10 ? 34 : ref.series.length <= 18 ? 28 : 23
  return (
    <div className={`relative aspect-[2/3] w-full overflow-hidden shadow-[0_1px_0_rgba(0,0,0,.4),0_14px_26px_-14px_rgba(0,0,0,.9)] ${className}`} style={{ background: bg }}>
      {item.image ? <Img item={item} full={big} className="absolute inset-0 size-full" alt={title} /> : (
        <>
          <div className="ht absolute inset-0 opacity-55" aria-hidden />
          <div aria-hidden className="absolute -left-[12%] -right-[12%] -bottom-[8%] h-[58%] -rotate-[8deg] opacity-90" style={{ background: band }} />
          <div aria-hidden className="absolute -left-[10%] -right-[14%] -bottom-[6%] h-[56%] translate-x-[3px] -translate-y-[2px] -rotate-[8deg] border-t-[3px] border-[#F4EDDB] opacity-25" />
          <div className="anton absolute inset-x-0 top-0 line-clamp-3 break-words px-[0.35em] pt-[0.3em] uppercase leading-[.9]"
            style={{ fontSize: fit * s, color: darkText ? '#1E1A14' : '#F4EDDB', textShadow: '2px 2px 0 rgba(0,0,0,.18)' }}>{ref.series}</div>
        </>
      )}
      {seal && (
        <div className="absolute grid place-items-center rounded-full border-2 border-pulp-ink bg-[#F4EDDB] leading-none text-pulp-ink"
          style={{ right: 8 * s, bottom: 8 * s, width: 64 * s, height: 64 * s }}>
          <div className="flex flex-col items-center">
            <span className="mono" style={{ fontSize: 8 * s, letterSpacing: '.1em' }}>Nº</span>
            <span className="anton" style={{ fontSize: 27 * s }}>{no}</span>
          </div>
        </div>
      )}
      {pub && <div className="mono absolute uppercase" style={{ left: 8 * s, bottom: 8 * s, background: '#1E1A14', color: '#F4EDDB', fontSize: 9 * s, letterSpacing: '.1em', padding: `${3 * s}px ${6 * s}px` }}>{pub}</div>}
    </div>
  )
}

/** Book cover: the photo, or a generated typographic cover (author, title, publisher, year). */
export function BookCover({ item, className = '', big }: { item: Item; className?: string; big?: boolean }) {
  const title = String(item.data.title ?? '')
  const author = first(item.data.authors)
  const bg = CLOTH[hash(title) % CLOTH.length]
  if (item.image) {
    return (
      <div className={`relative aspect-[2/3] overflow-hidden bg-surface-2 shadow-[0_14px_26px_-14px_rgba(0,0,0,.9)] ${className}`}>
        <Img item={item} full={big} className="absolute inset-0 size-full" alt={title} />
      </div>
    )
  }
  return (
    <div className={`relative flex aspect-[2/3] flex-col justify-between overflow-hidden text-[#EFE7D6] shadow-[0_14px_26px_-14px_rgba(0,0,0,.9)] ${className}`}
      style={{ background: bg, padding: big ? 34 : 14 }}>
      <div className="grain absolute inset-0 opacity-60" aria-hidden />
      <div className="mono relative uppercase" style={{ fontSize: big ? 11 : 8, letterSpacing: '.14em' }}>{author}</div>
      {big && <div aria-hidden className="relative my-6 size-24 rounded-full border border-[#EFE7D6]/50"><div className="absolute left-0 top-1/2 size-16 -translate-y-1/2 rounded-full bg-[#EFE7D6]" /></div>}
      <div className="serif relative leading-[1.02]" style={{ fontSize: big ? 38 : 17 }}>{title}</div>
      <div className="mono relative flex justify-between uppercase" style={{ fontSize: big ? 10 : 7, letterSpacing: '.12em' }}>
        <span className="truncate">{String(item.data.publisher ?? '')}</span><span>{item.data.year ? String(item.data.year) : ''}</span>
      </div>
      {big && <span className="mono absolute right-3 top-3 bg-black/25 px-1.5 py-0.5 text-[9px] uppercase tracking-[.1em]">capa gerada</span>}
    </div>
  )
}

/** Book spine: width from page count, height from title length (stable), read = gilt band. */
export function Spine({ item, on, onClick, compact }: { item: Item; on?: boolean; onClick?: () => void; compact?: boolean }) {
  const title = String(item.data.title ?? '')
  const pages = Number(item.data.pages) || 220
  const w = Math.round(Math.min(46, Math.max(18, 14 + pages / 28)))
  // compact: shorter and not clickable, for previews that are already inside a link
  const h = compact ? 196 + (hash(title + 'h') % 32) : 236 + (hash(title + 'h') % 64)
  const Tag = compact ? 'span' : 'button'
  const size = w >= 34 ? 17 : w >= 26 ? 15 : 13
  const surname = first(item.data.authors).split(/\s+/).pop() ?? ''
  const tip = `${title} — ${list(item.data.authors).join(', ')}`
  const read = item.data.read === true ? <i className="bd" aria-hidden /> : item.data.reading === true && <i className="bm" aria-hidden />
  // A real photo keeps its own proportions: fixed height (volumes of a set stay level), width follows the picture.
  if (item.spine) {
    return (
      <Tag type={compact ? undefined : 'button'} className="spine spine-photo" data-on={on} onClick={onClick} title={tip}>
        <img src={item.spine} alt={tip} style={{ height: compact ? 228 : 300 }} />
        {read}
      </Tag>
    )
  }
  return (
    <Tag type={compact ? undefined : 'button'} className="spine" data-on={on} onClick={onClick} title={tip}
      style={{ width: w, height: h, background: CLOTH[hash(title) % CLOTH.length] }}>
      {read}
      <span className="st" style={{ fontSize: size, maxHeight: h - 104 }}>{title}</span>
      <span className="sa">{surname}</span>
    </Tag>
  )
}

/** Hatched equipment placeholder (technical drawing). */
export function DeviceImg({ item, className = '', full, label }: { item: Item; className?: string; full?: boolean; label?: string }) {
  return (
    <div className={`hatch relative overflow-hidden border border-line bg-surface ${className}`}>
      {item.image ? <Img item={item} full={full} className="absolute inset-0 size-full object-contain p-2" alt={String(item.data.title ?? '')} />
        : label && <span className="meta absolute inset-0 grid place-items-center">{label}</span>}
    </div>
  )
}

/** Big-number strip (dashboards). */
export function StatStrip({ stats }: { stats: { label: string; value: React.ReactNode; hint?: React.ReactNode }[] }) {
  return (
    <div className="grid border border-line bg-surface sm:grid-cols-3 lg:grid-cols-6" style={{ gridTemplateColumns: undefined }}>
      {stats.map((s) => (
        <div key={s.label} className="min-w-0 border-b border-line p-5 last:border-b-0 sm:border-r sm:last:border-r-0 lg:border-b-0">
          <div className="label text-[10px]">{s.label}</div>
          <div className="serif mt-2 truncate text-[38px] leading-none">{s.value}</div>
          {s.hint && <div className="mt-2 truncate text-[12px] text-muted">{s.hint}</div>}
        </div>
      ))}
    </div>
  )
}

export function Loading({ label = 'Carregando…' }: { label?: string }) {
  return <p className="meta py-10">{label}</p>
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="hatch border border-dashed border-line p-12 text-center text-muted">{children}</div>
}
