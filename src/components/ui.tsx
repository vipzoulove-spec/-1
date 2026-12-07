import { useEffect, type ReactNode } from 'react'
import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useStore } from '../store'

export function Modal({
  open,
  title,
  onClose,
  children,
  footer
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onMouseDown={onClose}>
      <div
        className="flex max-h-[90vh] w-full max-w-[460px] flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
          <h3 className="text-[15px] font-semibold">{title}</h3>
          <button className="icon-btn h-7 w-7" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-gray-100 px-4 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="pointer-events-none fixed inset-x-0 top-14 z-[60] flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex max-w-full items-start gap-2 rounded-xl px-3 py-2 text-[13px] text-white shadow-lg ${
            t.type === 'err' ? 'bg-red-500' : t.type === 'info' ? 'bg-gray-800' : 'bg-wx'
          }`}
        >
          {t.type === 'err' ? <XCircle size={16} className="mt-0.5 shrink-0" /> : t.type === 'info' ? <Info size={16} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0" />}
          <span className="selectable break-all">{t.msg}</span>
        </div>
      ))}
    </div>
  )
}

export function Section({
  title,
  icon,
  right,
  children,
  className = ''
}: {
  title: string
  icon?: ReactNode
  right?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`card p-3 ${className}`}>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-gray-900">
          {icon && <span className="text-wx">{icon}</span>}
          {title}
        </h2>
        {right}
      </div>
      {children}
    </section>
  )
}

export function Empty({ text }: { text: string }) {
  return <div className="py-6 text-center text-xs text-gray-400">{text}</div>
}

export function confirmDialog(msg: string): boolean {
  return window.confirm(msg)
}

/** 金额输入（元），回调为分 */
export function MoneyInput({
  value,
  onChange,
  placeholder,
  className = ''
}: {
  value: number | null
  onChange: (fen: number | null) => void
  placeholder?: string
  className?: string
}) {
  return (
    <div className={`relative ${className}`}>
      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400">¥</span>
      <input
        type="number"
        step="0.01"
        min="0"
        className="input pl-6"
        placeholder={placeholder}
        value={value == null ? '' : value / 100}
        onChange={(e) => onChange(e.target.value === '' ? null : Math.round(Number(e.target.value) * 100))}
      />
    </div>
  )
}

export const today = (offsetDays = 0): string => {
  const d = new Date(Date.now() + offsetDays * 86400000)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
