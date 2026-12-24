import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from './lib/api'
import { Logo, ColIcon } from './components/brand'
import { meta, shortName } from './lib/meta'
import Home from './pages/Home'
import CollectionPage from './pages/Collection'
import { BoxPage } from './pages/Boxes'
import ItemPage from './pages/ItemPage'
import Settings from './pages/Settings'
import About from './pages/About'
import Present from './pages/Present'
import NowPlaying from './pages/NowPlaying'
import SearchPage from './pages/Search'
import Shortcuts from './components/Shortcuts'

const ORDER = ['vinyl', 'book', 'comic', 'electronic']

function CollectionHome() {
  const { col = '' } = useParams()
  return <Navigate to={meta[col]?.home ?? 'gallery'} replace />
}

function GlobalSearch() {
  const nav = useNavigate()
  const { pathname, search } = useLocation()
  const ref = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState(() => (pathname === '/search' ? new URLSearchParams(search).get('q') ?? '' : ''))
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.focus(); ref.current?.select() }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])
  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`) }}
      className="flex min-w-0 items-center gap-2.5 border border-line px-3 py-2 transition focus-within:border-muted lg:w-64">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="shrink-0 text-muted" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
      <input ref={ref} data-shortcut="search" onClick={(e) => e.currentTarget.focus()} type="search" aria-label="Buscar no arquivo" placeholder="Buscar em tudo" value={q} onChange={(e) => setQ(e.target.value)}
        className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint" />
      <kbd className="mono hidden border border-line px-1.5 text-[10px] text-faint sm:inline">⌘K</kbd>
    </form>
  )
}

export default function App() {
  const { data: cols } = useQuery({ queryKey: ['collections'], queryFn: api.collections })
  const { pathname } = useLocation()
  const [help, setHelp] = useState(false)
  const scope = pathname.startsWith('/c/') ? pathname.split('/')[2] : undefined
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  useEffect(() => {
    const bg = getComputedStyle(document.querySelector('.app-shell') ?? document.body).getPropertyValue('--bg').trim()
    if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
    document.body.dataset.collection = scope ?? ''
    // browser tab: "CALM — Discos de Vinil"; the favicon is the symbol
    const label = scope && cols?.find((c) => c.key === scope)?.label
    document.title = label ? `CALM — ${label}` : 'CALM — Collection Archive & Library Manager'
  }, [scope, cols])
  const sorted = [...(cols ?? [])].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key))

  // full-screen modes have their own frame
  if (pathname.startsWith('/present/') || pathname === '/now-playing') {
    return <Routes><Route path="/present/:col" element={<Present />} /><Route path="/now-playing" element={<NowPlaying />} /></Routes>
  }

  const item = (active: boolean) => `inline-flex items-baseline border-b py-1.5 text-[14px] transition ${active ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'}`

  return (
    <div data-collection={scope} className="app-shell">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-10 gap-y-3 px-5 py-4 md:px-10">
          <Link to="/" aria-label="CALM — Início" className="flex items-center"><Logo /></Link>
          <nav aria-label="Coleções" className="order-3 -mx-1 flex w-full gap-x-7 overflow-x-auto px-1 lg:order-none lg:w-auto lg:flex-1">
            {sorted.map((c) => (
              <NavLink key={c.key} to={`/c/${c.key}`} className={({ isActive }) => item(isActive) + ' whitespace-nowrap'}>
                <span className="mr-2 self-center"><ColIcon col={c.key} size={16} /></span>
                {shortName[c.key] ?? c.label}
                <span className="mono ml-1.5 text-[11px] text-faint">{c.count}</span>
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <GlobalSearch />
            <button type="button" aria-label="Atalhos de teclado" title="Atalhos de teclado (?)" onClick={() => setHelp(true)}
              className="mono hidden size-10 place-items-center text-[16px] text-muted transition hover:text-ink md:grid">?</button>
            <NavLink to="/settings" aria-label="Configurações" title="Configurações"
              className={({ isActive }) => `grid size-10 place-items-center transition ${isActive ? 'text-ink' : 'text-muted hover:text-ink'}`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
            </NavLink>
          </div>
        </div>
      </header>
      <Shortcuts open={help} setOpen={setHelp} />
      <main className="mx-auto max-w-[1360px] px-5 pb-24 pt-10 md:px-10 md:pt-14">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/c/:col" element={<CollectionHome />} />
          <Route path="/c/book/box/:id" element={<BoxPage />} />
          <Route path="/c/:col/item/:id" element={<ItemPage />} />
          <Route path="/c/:col/:tab" element={<CollectionPage />} />
          <Route path="/transfer" element={<Navigate to="/settings#transfer" replace />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/about" element={<About />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}
