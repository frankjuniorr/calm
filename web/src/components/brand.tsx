import type { CSSProperties, ReactNode } from 'react'
import { meta } from '../lib/meta'

/** CALM symbol: three concentric arcs (record grooves / archive rings) and the catalog-card tab. 48-unit grid. */
export function BrandMark({ size = 30, ink = '#EAE4D8', accent = '#C18A4B' }: { size?: number; ink?: string; accent?: string }) {
  // below 32px the strokes are reinforced so the arcs don't vanish
  const w = size < 32 ? 3.4 : 2.6
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden className="block shrink-0">
      <g stroke={ink} strokeWidth={w} strokeLinecap="round">
        <path d="M40.55 11.07A21 21 0 1 0 40.55 36.93" />
        <path d="M35.43 15.07A14.5 14.5 0 1 0 35.43 32.93" />
        <path d="M30.30 19.07A8 8 0 1 0 30.30 28.93" />
      </g>
      <path d="M27.5 24H44" stroke={accent} strokeWidth={w} strokeLinecap="round" />
      <circle cx="24" cy="24" r="3.1" fill={accent} />
    </svg>
  )
}

/** Horizontal lockup: symbol + CALM + spelled-out acronym with C·A·L·M marked. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-[11px]">
      <BrandMark size={30} />
      <span className="flex flex-col gap-[3px] leading-none">
        <span className="serif text-[24px] font-semibold tracking-[.16em] text-ink">CALM</span>
        {!compact && (
          <span className="mono whitespace-nowrap text-[9px] uppercase tracking-[.1em] text-ink/80">
            <b className="font-normal text-[#C18A4B]">C</b>ollection <b className="font-normal text-[#C18A4B]">A</b>rchive &amp;{' '}
            <b className="font-normal text-[#C18A4B]">L</b>ibrary <b className="font-normal text-[#C18A4B]">M</b>anager
          </span>
        )}
      </span>
    </span>
  )
}

const PATHS: Record<string, ReactNode> = {
  // record with centre label and two groove arcs
  vinyl: <>
    <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3" />
    <path d="M6.4 9.2A6.2 6.2 0 0 1 9.2 6.4" /><path d="M17.6 14.8a6.2 6.2 0 0 1-2.8 2.8" />
    <circle cx="12" cy="12" r=".7" fill="currentColor" stroke="none" />
  </>,
  // three spines on a shelf, one leaning
  book: <>
    <path d="M3 20.5h18" /><rect x="4" y="5" width="3.6" height="15.5" /><rect x="7.6" y="3" width="4.2" height="17.5" />
    <path d="M14 6.6l3.4-.9 3.9 14.2-3.4.9z" /><path d="M9 6.5h1.4M9 17h1.4" />
  </>,
  // comic page split into panels
  comic: <>
    <rect x="4" y="3" width="16" height="18" /><path d="M4 10.5h16M11.5 3v7.5M13 10.5V21M4 16h9" /><path d="M15.6 13.6h2.8M15.6 16h2.8" />
  </>,
  // chip with pins
  electronic: <>
    <rect x="6.5" y="6.5" width="11" height="11" /><rect x="9.75" y="9.75" width="4.5" height="4.5" />
    <path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3" />
  </>,
}

/** Collection icon — stroke only, always in the collection accent. Stroke thickens as the icon shrinks. */
export function ColIcon({ col, size = 16, color, style }: { col: string; size?: number; color?: string; style?: CSSProperties }) {
  const c = color ?? meta[col]?.accent ?? 'currentColor'
  const w = size >= 60 ? 1.3 : size >= 25 ? 1.4 : size >= 18 ? 1.5 : size >= 16 ? 1.5 : 1.6
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden className="block shrink-0" style={{ color: c, ...style }}>
      {PATHS[col]}
    </svg>
  )
}

/** Icon inside a square frame — page titles (64/92), dialogs (60), cards (44). */
export function IconFrame({ col, box = 64, icon }: { col: string; box?: number; icon?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center border border-line bg-surface" style={{ width: box, height: box }}>
      <ColIcon col={col} size={icon ?? Math.round(box * 0.565)} />
    </span>
  )
}
