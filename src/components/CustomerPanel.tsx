import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  PanelRight,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  Sparkles,
  TableProperties,
  Trash2,
  UserPlus,
  UserRound,
  X
} from 'lucide-react'
import type { Customer, CustomerListItem, CustomerStats, CustomerType, Note } from '@shared/types'
import { CUSTOMER_TYPE_LABEL, yuan2 } from '@shared/types'
import type { CustomerInput } from '@shared/api'
import { api } from '../api'
import { run, useStore, type MainTab } from '../store'
import { Modal, confirmDialog } from './ui'

const NAV_ITEMS: { id: MainTab; label: string; icon: typeof UserRound }[] = [
  { id: 'customer', label: '客户中心', icon: UserRound },
  { id: 'ai', label: 'AI 算价', icon: Sparkles },
  { id: 'prices', label: '价目表', icon: TableProperties },
  { id: 'settings', label: '设置', icon: Settings }
]

/* ---------------- 顶部翡翠绿弧形头部 + 悬浮胶囊导航 ---------------- */
export function TopDock({
  customer,
  onSwitchCustomer,
  onEditCustomer
}: {
  customer: Customer | null
  onSwitchCustomer: () => void
  onEditCustomer: () => void
}) {
  const { tab, setTab, desktop, setDesktop, toast } = useStore()
  const showCustomerBanner = tab === 'customer'

  const togglePin = async (): Promise<void> => {
    const next = await run(() => api.windowSetAlwaysOnTop(!desktop.alwaysOnTop))
    if (next) {
      setDesktop(next)
      toast(next.alwaysOnTop ? '已开启窗口置顶' : '已取消窗口置顶', 'info')
    }
  }

  const snap = async (): Promise<void> => {
    const r = await run(() => api.windowSnapRight())
    if (r) toast(r.snappedTo === 'wechat' ? '已贴靠在微信窗口右侧' : '已贴靠在屏幕右侧', 'info')
  }

  return (
    <header className={`dok-header shrink-0 px-3 pt-2.5 ${showCustomerBanner && customer ? 'pb-16' : 'pb-3.5'}`}>
      {/* 顶部栏：居中磨砂悬浮胶囊导航 + 右侧置顶/贴靠按钮 */}
      <div className="flex items-center justify-between gap-1.5">
        <button
          onClick={togglePin}
          title={desktop.alwaysOnTop ? '取消窗口置顶' : '窗口置顶 (Always on top)'}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition ${
            desktop.alwaysOnTop ? 'bg-white text-[#06A954] shadow-sm' : 'bg-black/15 text-white/85 hover:bg-black/25 hover:text-white'
          }`}
        >
          <Pin size={14} className={desktop.alwaysOnTop ? 'rotate-45' : ''} />
        </button>

        <nav className="inline-flex items-center gap-0.5 rounded-full bg-black/15 p-1 backdrop-blur-md">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                title={item.label}
                className={`flex items-center justify-center gap-1 rounded-full transition-all duration-200 ${
                  active
                    ? 'bg-white px-3 py-1.5 text-[12px] font-semibold text-[#06A954] shadow-[0_4px_12px_rgba(0,0,0,0.12)]'
                    : 'h-8 w-8 text-white/85 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Icon size={14} strokeWidth={active ? 2.2 : 1.9} />
                {active && <span>{item.label}</span>}
              </button>
            )
          })}
        </nav>

        <button
          onClick={snap}
          title="一键贴靠微信 / 屏幕右侧"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/15 text-white/85 transition hover:bg-black/25 hover:text-white"
        >
          <PanelRight size={14} />
        </button>
      </div>

      {/* 客户中心顶部信息条（嵌入在绿色弧形背景中） */}
      {showCustomerBanner && customer && (
        <div className="mt-3.5 flex items-center justify-between gap-2 px-1 text-white">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-gradient-to-br from-white/95 via-white/85 to-emerald-100/90 shadow-sm">
              <span className="text-[10px] font-bold leading-none text-emerald-700">
                {customer.type === 'monthly' ? '月结' : '现结'}
              </span>
              <span className="mt-0.5 font-mono text-[9px] text-gray-400">#{customer.id}</span>
            </div>
            <div className="min-w-0">
              <div className="truncate text-[16px] font-semibold leading-tight tracking-tight">{customer.name}</div>
              <div className="mt-0.5 flex items-center gap-1 truncate text-[11.5px] text-white/80">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-white" />
                <span>
                  {customer.wechatName || customer.phone || '本地客户档案'}
                  {customer.wechatName && customer.phone ? ` · ${customer.phone}` : ''}
                </span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
              title="编辑客户"
              onClick={onEditCustomer}
            >
              <Pencil size={14} />
            </button>
            <button
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
              title="切换客户"
              onClick={onSwitchCustomer}
            >
              <ArrowLeftRight size={14} />
            </button>
          </div>
        </div>
      )}
    </header>
  )
}

/* ---------------- 悬浮白色英雄看板卡（压在绿色头部下方） ---------------- */
export function HeroStatsCard({ customer }: { customer: Customer }) {
  const { version, setTab } = useStore()
  const [s, setS] = useState<CustomerStats | null>(null)

  useEffect(() => {
    run(() => api.customerStats(customer.id)).then((r) => r && setS(r))
  }, [customer.id, version])

  return (
    <div className="card-hero relative z-10 -mt-12 px-4 pb-3.5 pt-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12px] text-gray-500">待结算总金额</div>
          <div className="tnum mt-0.5 truncate text-[28px] font-bold leading-tight tracking-tight text-gray-950">
            ¥{s ? yuan2(s.unpaid) : '0.00'}
          </div>
        </div>
        <button className="btn-primary h-10 shrink-0 px-5 text-[13px] font-semibold" onClick={() => setTab('ai')}>
          <Sparkles size={14} /> AI 算价
        </button>
      </div>

      <div className="mt-3.5 grid grid-cols-4 divide-x divide-gray-100 border-t border-gray-100/90 pt-3 text-center">
        <Metric label="近1月" value={s ? `¥${yuan2(s.lastMonth)}` : '—'} />
        <Metric label="累计消费" value={s ? `¥${yuan2(s.total)}` : '—'} />
        <Metric label="距上次下单" value={s ? (s.daysSinceLastOrder == null ? '暂无' : `${s.daysSinceLastOrder} 天`) : '—'} />
        <div className="flex flex-col items-center justify-center px-1">
          <div className="text-[11px] text-gray-400">客户类型</div>
          <span
            className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
              customer.type === 'monthly' ? 'bg-[#FDE68A] text-[#92400E]' : 'bg-[#E8F9F0] text-[#059A4C]'
            }`}
          >
            {customer.type === 'monthly' ? '月度结算' : '现结'}
          </span>
        </div>
      </div>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-1">
      <div className="text-[11px] text-gray-400">{label}</div>
      <div className="tnum mt-1 truncate text-[12.5px] font-bold text-gray-900">{value}</div>
    </div>
  )
}

/* ---------------- 客户切换弹窗 ---------------- */
export function CustomerPickerModal({
  open,
  currentId,
  onClose,
  onSelect,
  onCreateNew
}: {
  open: boolean
  currentId: number | null
  onClose: () => void
  onSelect: (id: number) => void
  onCreateNew: (initialName: string) => void
}) {
  const version = useStore((s) => s.version)
  const [q, setQ] = useState('')
  const [list, setList] = useState<CustomerListItem[]>([])

  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => run(() => api.customerList(q)).then((r) => r && setList(r)), 100)
    return () => clearTimeout(t)
  }, [open, q, version])

  return (
    <Modal open={open} title="选择或切换客户" onClose={onClose}>
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-3 py-1.5 focus-within:border-wx focus-within:bg-white">
          <Search size={15} className="text-gray-400" />
          <input
            autoFocus
            className="flex-1 bg-transparent text-[13px] outline-none"
            placeholder="搜索客户名称 / 电话 / 微信名"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && list[0]) {
                onSelect(list[0].id)
                onClose()
              }
            }}
          />
          {q && (
            <button className="text-gray-400 hover:text-gray-600" onClick={() => setQ('')}>
              <X size={14} />
            </button>
          )}
        </div>

        <div className="max-h-72 space-y-1.5 overflow-y-auto py-0.5">
          {list.map((c) => {
            const active = c.id === currentId
            return (
              <button
                key={c.id}
                onClick={() => {
                  onSelect(c.id)
                  onClose()
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-left transition ${
                  active ? 'border-wx/50 bg-[#E8F9F0]/60' : 'border-gray-100 bg-white hover:border-gray-200 hover:bg-gray-50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-semibold text-gray-900">{c.name}</span>
                    {c.type === 'monthly' && <span className="tag bg-[#FEF3C7] text-[#92400E]">月结</span>}
                  </div>
                  {(c.wechatName || c.phone) && (
                    <div className="mt-0.5 truncate text-[11px] text-gray-400">
                      {c.wechatName} {c.phone}
                    </div>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  {c.unpaid > 0 ? (
                    <div className="tnum text-xs font-semibold text-orange-500">待结 ¥{yuan2(c.unpaid)}</div>
                  ) : (
                    <div className="text-[11px] text-gray-400">已结清</div>
                  )}
                </div>
              </button>
            )
          })}
          {list.length === 0 && <div className="py-8 text-center text-xs text-gray-400">没有找到匹配的客户</div>}
        </div>

        <button
          className="btn-primary w-full"
          onClick={() => {
            onClose()
            onCreateNew(q)
          }}
        >
          <UserPlus size={15} /> 新建客户{q ? `「${q}」` : ''}
        </button>
      </div>
    </Modal>
  )
}

/* ---------------- 新建/编辑客户弹窗 ---------------- */
export function CustomerForm({
  open,
  initial,
  customerId,
  onClose,
  onSaved,
  onDelete
}: {
  open: boolean
  initial: CustomerInput
  customerId?: number
  onClose: () => void
  onSaved: (c: Customer) => void
  onDelete?: () => void
}) {
  const [f, setF] = useState<CustomerInput>(initial)
  const bump = useStore((s) => s.bump)
  useEffect(() => {
    if (open) setF(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const save = async (): Promise<void> => {
    const c = await run(() => (customerId ? api.customerUpdate(customerId, f) : api.customerCreate(f)), customerId ? '已保存' : '客户已创建')
    if (c) {
      bump()
      onSaved(c)
    }
  }

  return (
    <Modal
      open={open}
      title={customerId ? '编辑客户档案' : '新建客户'}
      onClose={onClose}
      footer={
        <>
          {onDelete && (
            <button className="btn-danger mr-auto" onClick={onDelete}>
              <Trash2 size={14} /> 删除
            </button>
          )}
          <button className="btn-ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn-primary" onClick={save}>
            保存
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="label">客户名称 *</label>
          <input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">电话</label>
            <input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </div>
          <div>
            <label className="label">微信名</label>
            <input className="input" value={f.wechatName} onChange={(e) => setF({ ...f, wechatName: e.target.value })} />
          </div>
        </div>
        <div>
          <label className="label">结算方式</label>
          <div className="flex gap-2">
            {(Object.keys(CUSTOMER_TYPE_LABEL) as CustomerType[]).map((t) => (
              <button
                key={t}
                className={`btn flex-1 border ${f.type === t ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200 bg-white text-gray-600'}`}
                onClick={() => setF({ ...f, type: t })}
              >
                {CUSTOMER_TYPE_LABEL[t]}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}

/* ---------------- 客户备注卡片（极简清爽风格） ---------------- */
export function NotesPanel({ customerId }: { customerId: number }) {
  const [notes, setNotes] = useState<Note[]>([])
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [editId, setEditId] = useState<number | null>(null)
  const [editText, setEditText] = useState('')
  const [collapsed, setCollapsed] = useState(false)

  const load = useCallback(() => {
    run(() => api.noteList(customerId)).then((r) => r && setNotes(r))
  }, [customerId])
  useEffect(load, [load])

  const add = async (): Promise<void> => {
    if (!text.trim()) return
    await run(() => api.noteAdd(customerId, text), '备注已保存')
    setText('')
    setAdding(false)
    load()
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <h3 className="text-[14px] font-bold text-gray-900">客户备注</h3>
        <button className="icon-btn h-7 w-7 text-gray-600 hover:bg-white" title="添加备注" onClick={() => setAdding((v) => !v)}>
          <Plus size={16} />
        </button>
      </div>

      <div className="card overflow-hidden">
        {adding && (
          <div className="border-b border-gray-100 p-3">
            <textarea
              autoFocus
              rows={2}
              className="input resize-none"
              placeholder="例如：打样完成后先发照片，客户确认后再安排生产。"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add()
              }}
            />
            <div className="mt-2 flex justify-end gap-1.5">
              <button className="btn-ghost btn-sm" onClick={() => setAdding(false)}>
                取消
              </button>
              <button className="btn-primary btn-sm" onClick={add}>
                保存
              </button>
            </div>
          </div>
        )}

        {notes.length === 0 && !adding ? (
          <div className="px-4 py-4 text-center text-xs text-gray-400">暂无备注，点右上角 + 记录客户偏好与注意事项</div>
        ) : (
          <ul className="divide-y divide-gray-100/90">
            {(collapsed ? notes.slice(0, 2) : notes).map((n) =>
              editId === n.id ? (
                <li key={n.id} className="space-y-2 p-3">
                  <textarea autoFocus rows={2} className="input resize-none" value={editText} onChange={(e) => setEditText(e.target.value)} />
                  <div className="flex justify-end gap-1">
                    <button className="icon-btn h-7 w-7" onClick={() => setEditId(null)}>
                      <X size={14} />
                    </button>
                    <button
                      className="icon-btn h-7 w-7 text-wx"
                      onClick={async () => {
                        await run(() => api.noteUpdate(n.id, editText))
                        setEditId(null)
                        load()
                      }}
                    >
                      <Check size={14} />
                    </button>
                  </div>
                </li>
              ) : (
                <li key={n.id} className="group flex items-start justify-between gap-2 px-3.5 py-2.5 transition hover:bg-gray-50/70">
                  <div className="min-w-0 flex-1">
                    <div className="selectable whitespace-pre-wrap text-[13px] leading-snug text-gray-800">{n.content}</div>
                    <div className="mt-1 text-[11px] text-gray-400">{n.updatedAt.slice(0, 16).replace(/-/g, '/')}</div>
                  </div>
                  <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                    <button
                      className="rounded-full p-1 text-gray-400 hover:bg-gray-200/70 hover:text-gray-700"
                      onClick={() => {
                        setEditId(n.id)
                        setEditText(n.content)
                      }}
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      className="rounded-full p-1 text-gray-400 hover:bg-red-50 hover:text-red-500"
                      onClick={async () => {
                        if (!confirmDialog('删除这条备注？')) return
                        await run(() => api.noteRemove(n.id))
                        load()
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </li>
              )
            )}
          </ul>
        )}

        {notes.length > 2 && (
          <button
            className="flex w-full items-center justify-center border-t border-gray-100 py-1.5 text-gray-400 hover:bg-gray-50 hover:text-gray-600"
            onClick={() => setCollapsed((v) => !v)}
          >
            <ChevronDown size={15} className={`transition-transform ${collapsed ? '' : 'rotate-180'}`} />
          </button>
        )}
      </div>
    </div>
  )
}
