export interface Track { pos: string; title: string; dur: string }
export interface Side { side: string; tracks: Track[] }

export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Parses lines "A1 | Title | 3:45" into sides (A, B, C…). Tracks without a side letter go to side ''. */
export function parseTracklist(text: unknown): Side[] {
  if (typeof text !== 'string' || !text.trim()) return []
  const sides: Side[] = []
  for (const line of text.split('\n')) {
    const [pos = '', title = '', dur = ''] = line.split('|').map((x) => x.trim())
    if (!title) continue
    const side = /^([A-Za-z])\d*/.exec(pos)?.[1].toUpperCase() ?? ''
    let g = sides.find((x) => x.side === side)
    if (!g) sides.push((g = { side, tracks: [] }))
    g.tracks.push({ pos, title, dur })
  }
  return sides.sort((a, b) => a.side.localeCompare(b.side))
}

/** First track title containing the query (accent/case-insensitive), if any. */
export function findTrack(text: unknown, q: string): string | undefined {
  if (typeof text !== 'string' || !q.trim()) return undefined
  const n = norm(q.trim())
  return parseTracklist(text).flatMap((s) => s.tracks).find((t) => norm(t.title).includes(n))?.title
}
