import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export default function Modal({ title, eyebrow, onClose, children, wide }: { title: string; eyebrow?: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal aria-label={title} className={`rise relative my-8 w-full border border-line bg-surface shadow-[0_30px_60px_-20px_rgba(0,0,0,.8)] ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-7 pb-5 pt-6">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
            <h2 className="serif text-[32px] leading-none">{title}</h2>
          </div>
          <button aria-label="Fechar" className="grid size-10 shrink-0 place-items-center border border-line text-muted transition hover:border-ink hover:text-ink" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="px-7 py-6">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
