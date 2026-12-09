import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Info } from 'lucide-react'

interface ConfirmOpts { title?: string; message: string; confirmLabel?: string; danger?: boolean }
interface Ctx {
  confirm: (o: ConfirmOpts | string) => Promise<boolean>
  alert: (message: string, title?: string) => Promise<void>
}
type State = { kind: 'confirm' | 'alert'; opts: ConfirmOpts; resolve: (v: boolean) => void } | null

const DialogCtx = createContext<Ctx>(null as never)
export const useDialogs = () => useContext(DialogCtx)

/** In-app replacements for window.confirm / window.alert, styled like the rest of the UI. */
export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [st, setSt] = useState<State>(null)
  const btn = useRef<HTMLButtonElement>(null)

  const confirm = useCallback((o: ConfirmOpts | string) => new Promise<boolean>((resolve) =>
    setSt({ kind: 'confirm', opts: typeof o === 'string' ? { message: o, danger: true } : o, resolve })), [])
  const alert = useCallback((message: string, title = 'Algo deu errado') => new Promise<void>((resolve) =>
    setSt({ kind: 'alert', opts: { title, message }, resolve: () => resolve() })), [])

  const close = (v: boolean) => { st?.resolve(v); setSt(null) }

  useEffect(() => {
    if (!st) return
    btn.current?.focus()
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); st.resolve(false); setSt(null) }
    }
    window.addEventListener('keydown', h, true) // capture: runs before the dialog underneath
    return () => window.removeEventListener('keydown', h, true)
  }, [st])

  const danger = st?.kind === 'alert' || st?.opts.danger
  return (
    <DialogCtx.Provider value={{ confirm, alert }}>
      {children}
      {st && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
          <div role="alertdialog" aria-modal className="rise w-full max-w-md border border-line bg-surface p-7 shadow-[0_30px_60px_-20px_rgba(0,0,0,.8)]">
            <div className="flex gap-4">
              <div className={`mt-1 grid size-9 shrink-0 place-items-center border ${danger ? 'border-[#e8907f]/50 text-[#e8907f]' : 'border-accent/50 text-accent'}`}>
                {danger ? <AlertTriangle size={16} /> : <Info size={16} />}
              </div>
              <div className="min-w-0">
                <div className="eyebrow mb-1" style={danger ? { color: '#e8907f' } : undefined}>{st.kind === 'alert' ? 'Aviso' : 'Confirmação'}</div>
                <h2 className="serif text-[26px] leading-tight">{st.opts.title ?? 'Confirmar'}</h2>
                <p className="mt-1 whitespace-pre-line break-words text-sm text-zinc-400">{st.opts.message}</p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              {st.kind === 'confirm' && <button className="btn" onClick={() => close(false)}>Cancelar</button>}
              <button ref={btn} className={`btn ${st.kind === 'confirm' && st.opts.danger ? 'border-[#e8907f] bg-[#e8907f] font-semibold text-bg hover:border-[#e8907f]' : 'btn-accent'}`}
                onClick={() => close(true)}>{st.kind === 'alert' ? 'Entendi' : st.opts.confirmLabel ?? 'Confirmar'}</button>
            </div>
          </div>
        </div>
      )}
    </DialogCtx.Provider>
  )
}
