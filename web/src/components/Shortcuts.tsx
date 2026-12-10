import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Modal from './Modal'
import { meta } from '../lib/meta'
import { COLLECTION_KEYS, SHORTCUTS } from '../lib/shortcuts'

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || el.matches('input:not([type=checkbox]):not([type=radio]), textarea, select'))

/** Click the element a page marked with data-shortcut="…", if the page has one. */
const press = (name: string) => document.querySelector<HTMLElement>(`[data-shortcut="${name}"]`)?.click()

/** Moves the focus through the item links of the page. */
function step(delta: number) {
  const links = [...document.querySelectorAll<HTMLElement>('main a[href*="/item/"]')].filter((a) => a.offsetParent !== null)
  if (links.length === 0) return
  const i = links.indexOf(document.activeElement as HTMLElement)
  const next = links[i < 0 ? 0 : Math.min(Math.max(i + delta, 0), links.length - 1)]
  next.focus()
  next.scrollIntoView({ block: 'nearest' })
}

/** Global key handling and the "?" help dialog. */
export default function Shortcuts({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const nav = useNavigate()
  const { pathname } = useLocation()
  const [pending, setPending] = useState(false) // "g" was pressed, waiting for the destination
  const timer = useRef(0)

  useEffect(() => {
    const goto = (v: boolean) => {
      window.clearTimeout(timer.current)
      setPending(v)
      if (v) timer.current = window.setTimeout(() => setPending(false), 1500)
    }
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      if (typing(e.target)) {
        if (e.key === 'Escape') (e.target as HTMLElement).blur()
        return
      }
      // dialogs and open menus keep the keyboard to themselves
      if (document.querySelector('[role="dialog"], [role="alertdialog"], .menu')) return
      const [, scope, col, tab] = pathname.split('/')
      const section = scope === 'c' ? meta[col] : undefined

      if (pending) {
        goto(false)
        const to = e.key === 'i' ? '/' : e.key === 'a' ? '/settings' : COLLECTION_KEYS[e.key] && `/c/${COLLECTION_KEYS[e.key]}`
        if (to) { e.preventDefault(); nav(to) }
        return
      }
      const run: Record<string, () => void> = {
        '?': () => setOpen(true),
        '/': () => press('search'),
        g: () => goto(true),
        n: () => press('new'),
        a: () => press('add'),
        e: () => press('edit'),
        f: () => press('filter'),
        u: () => { if (section && tab === 'item') nav(`/c/${col}`) },
        j: () => step(1),
        k: () => step(-1),
        '[': () => cycle(-1),
        ']': () => cycle(1),
      }
      function cycle(delta: number) {
        if (!section) return
        const keys = section.tabs.map((t) => t.key)
        const i = keys.indexOf(tab)
        if (i >= 0) nav(`/c/${col}/${keys[(i + delta + keys.length) % keys.length]}`)
      }
      const action = run[e.key]
      if (action) { e.preventDefault(); action() }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [pathname, pending, nav, setOpen])

  return (
    <>
      {pending && <div role="status" className="mono fixed bottom-5 right-5 z-40 border border-accent bg-surface px-3 py-2 text-[12px] text-ink">g … <span className="text-muted">i · d · l · q · e · a</span></div>}
      {open && (
        <Modal title="Atalhos de teclado" wide onClose={() => setOpen(false)}>
          <div className="grid gap-x-10 gap-y-7 sm:grid-cols-2">
            {SHORTCUTS.map((g) => (
              <section key={g.title}>
                <h3 className="serif mb-2 border-b border-line pb-1 text-[20px]">{g.title}</h3>
                <dl className="space-y-1.5">
                  {g.items.map(([keys, what]) => (
                    <div key={what} className="flex items-center justify-between gap-4 text-[13px]">
                      <dt className="text-muted">{what}</dt>
                      <dd className="flex shrink-0 gap-1">{keys.map((k) => <kbd key={k} className="mono min-w-6 border border-line bg-surface-2 px-1.5 py-0.5 text-center text-[11px] text-ink">{k}</kbd>)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
