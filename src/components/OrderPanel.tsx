import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Copy,
  Download,
  Plus,
  RotateCcw,
  Trash2,
  Wallet
} from 'lucide-react'
import type { Customer, Followup, Order, OrderStatus } from '@shared/types'
import { yuan, yuan2 } from '@shared/types'
import { api } from '../api'
import { run, useStore } from '../store'
import { NotesPanel } from './CustomerPanel'
import { Empty, Modal, MoneyInput, confirmDialog, today } from './ui'

type SubTab = 'followup' | 'active' | 'history'

const PAY_METHODS = ['微信', '支付宝', '现金', '对公转账', '其他']

const PAY_BADGE: Record<Order['payStatus'], { text: string; cls: string }> = {
  unpaid: { text: '待结算', cls: 'bg-[#E8F9F0] text-[#059A4C]' },
  partial: { text: '部分收款', cls: 'bg-blue-50 text-blue-600' },
  paid: { text: '已结清', cls: 'bg-gray-100 text-gray-500' }
}

const STATUS_LABEL: Record<OrderStatus, string> = {
  active: '进行中',
  done: '已完成',
  cancelled: '已取消'
}

function fmtDateGroup(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : iso.slice(0, 10)
}

export function CustomerTabs({ customer }: { customer: Customer | null }) {
  const { version, bump, toast } = useStore()
  const [sub, setSub] = useState<SubTab>('active')
  const [onlyCurrent, setOnlyCurrent] = useState(true)
  const [activeOrders, setActiveOrders] = useState<Order[]>([])
  const [historyOrders, setHistoryOrders] = useState<Order[]>([])
  const [followups, setFollowups] = useState<Followup[]>([])
  const [showDone, setShowDone] = useState(false)

  const [payOrder, setPayOrder] = useState<Order | null>(null)
  const [settleOpen, setSettleOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)

  const scopeId = customer && onlyCurrent ? customer.id : null

  const load = useCallback(() => {
    run(() => api.orderList(scopeId, 'active')).then((r) => r && setActiveOrders(r))
    run(() => api.orderList(scopeId, 'history')).then((r) => r && setHistoryOrders(r))
    run(() => api.followupList(scopeId, showDone)).then((r) => r && setFollowups(r))
  }, [scopeId, showDone])

  useEffect(() => {
    load()
  }, [load, version])

  const orders = sub === 'active' ? activeOrders : historyOrders
  const groupedOrders = useMemo(() => {
    const map = new Map<string, Order[]>()
    for (const o of orders) {
      const k = fmtDateGroup(o.createdAt)
      const arr = map.get(k)
      if (arr) arr.push(o)
      else map.set(k, [o])
    }
    return Array.from(map.entries())
  }, [orders])

  return (
    <div className="space-y-3">
      {/* 苹果风胶囊分段器（仿 DOK：跟进 / 进行中 N / 历史订单） */}
      <div className="flex items-center justify-between gap-2">
        <div className="pill-track flex-1">
          <button className={`pill-item flex-1 ${sub === 'followup' ? 'pill-item-active' : ''}`} onClick={() => setSub('followup')}>
            跟进
          </button>
          <button className={`pill-item flex-1 ${sub === 'active' ? 'pill-item-active' : ''}`} onClick={() => setSub('active')}>
            进行中
            {activeOrders.length > 0 && (
              <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#E8F9F0] px-1 text-[10px] font-bold text-[#059A4C]">
                {activeOrders.length}
              </span>
            )}
          </button>
          <button className={`pill-item flex-1 ${sub === 'history' ? 'pill-item-active' : ''}`} onClick={() => setSub('history')}>
            历史订单
          </button>
        </div>

        {customer && (
          <div className="pill-track shrink-0 p-0.5 text-[11px]">
            <button
              className={`rounded-full px-2 py-1 transition ${onlyCurrent ? 'bg-white font-medium text-gray-900 shadow-sm' : 'text-gray-500'}`}
              onClick={() => setOnlyCurrent(true)}
            >
              当前
            </button>
            <button
              className={`rounded-full px-2 py-1 transition ${!onlyCurrent ? 'bg-white font-medium text-gray-900 shadow-sm' : 'text-gray-500'}`}
              onClick={() => setOnlyCurrent(false)}
            >
              全部
            </button>
          </div>
        )}
      </div>

      {/* 订单快捷工具条 */}
      {sub !== 'followup' && (
        <div className="flex gap-2">
          {customer && (
            <button className="btn-soft btn-sm flex-1" onClick={() => setSettleOpen(true)}>
              <Wallet size={13} /> 批量结账
            </button>
          )}
          <button className="btn-ghost btn-sm flex-1" onClick={() => setExportOpen(true)}>
            <Download size={13} /> 导出对账单
          </button>
        </div>
      )}

      {/* 内容区 */}
      {sub === 'followup' ? (
        <div className="space-y-4">
          {customer && <NotesPanel customerId={customer.id} />}
          <FollowupsTimeline
            customer={customer}
            list={followups}
            showDone={showDone}
            onToggleShowDone={() => setShowDone((v) => !v)}
            onChanged={() => {
              bump()
              load()
            }}
          />
        </div>
      ) : groupedOrders.length === 0 ? (
        <div className="card">
          <Empty text={sub === 'active' ? '暂无进行中的订单' : '暂无历史订单'} />
        </div>
      ) : (
        <div className="relative space-y-4 pl-4">
          {/* 左侧极细时间轴线 */}
          <div className="pointer-events-none absolute bottom-3 left-[5px] top-2 w-[1.5px] bg-gray-200/90" />
          {groupedOrders.map(([dateLabel, list]) => (
            <div key={dateLabel} className="space-y-2.5">
              <div className="relative flex items-center gap-2 text-xs font-medium text-gray-500">
                <span className="absolute -left-4 h-[11px] w-[11px] rounded-full border-[2.5px] border-wx bg-white" />
                <span>{dateLabel}</span>
              </div>
              {list.map((o) => (
                <OrderTimelineCard
                  key={o.id}
                  order={o}
                  showCustomer={!scopeId}
                  onPay={() => setPayOrder(o)}
                  onRefresh={() => {
                    bump()
                    load()
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      {payOrder && (
        <PaymentModal
          order={payOrder}
          onClose={() => setPayOrder(null)}
          onSaved={() => {
            setPayOrder(null)
            bump()
            load()
          }}
        />
      )}

      {customer && (
        <SettleModal
          open={settleOpen}
          customer={customer}
          onClose={() => setSettleOpen(false)}
          onSaved={(msg) => {
            setSettleOpen(false)
            toast(msg)
            bump()
            load()
          }}
        />
      )}

      <ExportModal open={exportOpen} customer={customer} onClose={() => setExportOpen(false)} />
    </div>
  )
}

function OrderTimelineCard({
  order,
  showCustomer,
  onPay,
  onRefresh
}: {
  order: Order
  showCustomer: boolean
  onPay: () => void
  onRefresh: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const unpaid = Math.max(0, order.total - order.paid)
  const badge = PAY_BADGE[order.payStatus]
  const firstTitle = order.items[0]?.title ?? '未命名项目'

  const setStatus = async (status: OrderStatus): Promise<void> => {
    await run(() => api.orderSetStatus(order.id, status), `已标记为「${STATUS_LABEL[status]}」`)
    onRefresh()
  }

  const copySummary = async (): Promise<void> => {
    const lines = [
      `订单号：${order.orderNo}`,
      ...order.items.map((it) => `· ${it.title}：¥${yuan2(it.amount)}`),
      `合计：¥${yuan2(order.total)}${unpaid > 0 ? `（已收 ¥${yuan2(order.paid)}，待结 ¥${yuan2(unpaid)}）` : '（已结清）'}`
    ].join('\n')
    await run(() => api.clipboardWrite(lines), '已复制订单清单')
  }

  const remove = async (): Promise<void> => {
    if (!confirmDialog(`确定删除订单 ${order.orderNo}？关联收款记录也会一并删除。`)) return
    await run(() => api.orderRemove(order.id), '订单已删除')
    onRefresh()
  }

  const delPayment = async (pid: number): Promise<void> => {
    if (!confirmDialog('撤销这笔收款记录？')) return
    await run(() => api.paymentRemove(pid), '已撤销收款')
    onRefresh()
  }

  return (
    <div className={`card p-3.5 transition ${order.status === 'cancelled' ? 'opacity-60' : ''}`}>
      {/* 头部：主项目 + 金额 */}
      <button className="flex w-full items-start justify-between gap-2 text-left" onClick={() => setExpanded((v) => !v)}>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14.5px] font-bold text-gray-900">
            {firstTitle}
            {order.items.length > 1 && <span className="ml-1 text-xs font-normal text-gray-400">等 {order.items.length} 项</span>}
          </div>
          <div className="mt-0.5 text-[11.5px] text-gray-400">
            单号 {order.orderNo}
            {showCustomer && order.customerName ? ` · ${order.customerName}` : ''}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 text-right">
          <div>
            <div className="tnum text-[16px] font-bold text-gray-950">¥{yuan2(order.total)}</div>
            {order.status !== 'cancelled' && unpaid > 0 && unpaid < order.total && (
              <div className="tnum text-[10.5px] font-medium text-orange-500">待结 ¥{yuan2(unpaid)}</div>
            )}
          </div>
          <ChevronRight size={15} className={`text-gray-300 transition-transform ${expanded ? 'rotate-90' : ''}`} />
        </div>
      </button>

      {/* 状态微标签 */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {order.status !== 'cancelled' ? (
          <span className={`tag ${badge.cls}`}>{badge.text}</span>
        ) : (
          <span className="tag bg-gray-100 text-gray-500">已取消</span>
        )}
        {order.status === 'done' && <span className="tag bg-gray-100 text-gray-500">已完成</span>}
        {order.payments.length > 0 && (
          <span className="text-[11px] text-gray-400">
            已收 {order.payments.length} 笔 · ¥{yuan2(order.paid)}
          </span>
        )}
      </div>

      {/* 展开详情 */}
      {expanded && (
        <div className="mt-3 space-y-2 border-t border-gray-100 pt-2.5">
          <ul className="space-y-1.5">
            {order.items.map((it) => (
              <li key={it.id} className="text-xs">
                <div className="flex justify-between gap-2 text-gray-700">
                  <span className="selectable flex-1">{it.title}</span>
                  <span className="tnum shrink-0 font-semibold">¥{yuan2(it.amount)}</span>
                </div>
                {it.detail.length > 0 && (
                  <div className="mt-0.5 pl-2 text-[11px] text-gray-400">
                    {it.detail.map((d, i) => (
                      <div key={i}>· {d}</div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>

          {order.remark && <div className="rounded-xl bg-[#F6F8FA] px-2.5 py-1.5 text-[11.5px] text-gray-500">备注：{order.remark}</div>}

          {order.payments.length > 0 && (
            <div className="rounded-xl bg-[#F2FBF6] p-2.5 text-[11.5px]">
              <div className="mb-1 font-semibold text-[#059A4C]">收款记录</div>
              {order.payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between py-0.5 text-gray-600">
                  <span>
                    {p.createdAt.slice(5, 16)} {p.method && `[${p.method}]`} {p.note}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <strong className="tnum text-[#059A4C]">+¥{yuan2(p.amount)}</strong>
                    <button className="text-gray-400 hover:text-red-500" title="撤销" onClick={() => delPayment(p.id)}>
                      <Trash2 size={11} />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-1.5 pt-1">
            {order.status !== 'cancelled' && (
              <button className="btn-ghost btn-sm text-gray-400" onClick={() => setStatus('cancelled')}>
                作废
              </button>
            )}
            <button className="btn-danger btn-sm" onClick={remove}>
              删除
            </button>
          </div>
        </div>
      )}

      {/* 底部操作行（仿 DOK：绿色胶囊「操作收款」+ 右侧圆形图标按钮） */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {order.status !== 'cancelled' && unpaid > 0 && (
            <button className="btn-primary h-8 px-4 text-xs" onClick={onPay}>
              操作收款
            </button>
          )}
          {order.status === 'active' ? (
            <button className="btn-ghost h-8 px-3 text-xs" onClick={() => setStatus('done')}>
              <Check size={13} /> 完成
            </button>
          ) : (
            <button className="btn-ghost h-8 px-3 text-xs" onClick={() => setStatus('active')}>
              <RotateCcw size={12} /> 恢复
            </button>
          )}
        </div>

        <button
          className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F5F7] text-gray-500 transition hover:bg-gray-200 hover:text-gray-800"
          title="复制订单清单"
          onClick={copySummary}
        >
          <Copy size={14} />
        </button>
      </div>
    </div>
  )
}

/* ---------------- 待跟进时间线（仿 DOK img_8） ---------------- */
function FollowupsTimeline({
  customer,
  list,
  showDone,
  onToggleShowDone,
  onChanged
}: {
  customer: Customer | null
  list: Followup[]
  showDone: boolean
  onToggleShowDone: () => void
  onChanged: () => void
}) {
  const [adding, setAdding] = useState(false)
  const [content, setContent] = useState('')
  const [dueDate, setDueDate] = useState(today())

  const add = async (): Promise<void> => {
    if (!customer || !content.trim()) return
    await run(() => api.followupAdd(customer.id, content, dueDate), '已添加待跟进')
    setContent('')
    setAdding(false)
    onChanged()
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="text-[14px] font-bold text-gray-900">待跟进</span>
          <button className="text-xs text-gray-400 hover:text-wx" onClick={onToggleShowDone}>
            {showDone ? '隐藏已完成' : '看已完成'}
          </button>
        </div>
        {customer && (
          <button className="icon-btn h-7 w-7 text-gray-600 hover:bg-white" title="新增待跟进" onClick={() => setAdding((v) => !v)}>
            <Plus size={16} />
          </button>
        )}
      </div>

      {adding && customer && (
        <div className="card space-y-2 p-3">
          <input
            autoFocus
            className="input text-xs"
            placeholder="例如：确认春季样册的交付时间"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
          />
          <div className="flex items-center gap-2">
            <div className="flex flex-1 items-center gap-1.5 text-xs text-gray-500">
              <CalendarClock size={14} className="text-wx" />
              <input type="date" className="input py-1 text-xs" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <button className="btn-primary btn-sm" disabled={!content.trim()} onClick={add}>
              添加
            </button>
          </div>
        </div>
      )}

      {list.length === 0 ? (
        <div className="card">
          <Empty text="暂无待跟进事项" />
        </div>
      ) : (
        <div className="relative space-y-2.5 pl-4">
          <div className="pointer-events-none absolute bottom-3 left-[5px] top-3 w-[1.5px] bg-gray-200/90" />
          {list.map((f) => (
            <div key={f.id} className="relative">
              <span className="pointer-events-none absolute -left-4 top-4 h-[11px] w-[11px] rounded-full border-[2.5px] border-wx bg-white" />
              <div className="card group flex items-center justify-between gap-2.5 px-3.5 py-3">
                <div className="min-w-0 flex-1">
                  <div className={`text-[13.5px] font-semibold ${f.done ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{f.content}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="tag bg-[#E8F9F0] text-[#059A4C]">计划日期 {f.dueDate}</span>
                    {f.customerName && <span className="text-[11px] text-gray-400">{f.customerName}</span>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    className="hidden rounded-full p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500 group-hover:block"
                    onClick={async () => {
                      await run(() => api.followupRemove(f.id))
                      onChanged()
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                  <button
                    className="text-wx transition hover:scale-110"
                    onClick={async () => {
                      await run(() => api.followupToggle(f.id, !f.done))
                      onChanged()
                    }}
                  >
                    {f.done ? <CheckCircle2 size={20} /> : <Circle size={20} className="text-gray-300" />}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ---------------- 单笔收款弹窗（支持分次收款/定金） ---------------- */
function PaymentModal({ order, onClose, onSaved }: { order: Order; onClose: () => void; onSaved: () => void }) {
  const remain = Math.max(0, order.total - order.paid)
  const [amount, setAmount] = useState<number | null>(remain)
  const [method, setMethod] = useState('微信')
  const [note, setNote] = useState('')

  const save = async (): Promise<void> => {
    const r = await run(() => api.paymentAdd(order.id, amount, method, note.trim()), '已登记收款')
    if (r !== undefined) onSaved()
  }

  return (
    <Modal
      open
      title={`操作收款 · ${order.orderNo}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn-primary" onClick={save}>
            确认收款
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex justify-between rounded-2xl bg-[#F6F8FA] px-3.5 py-2.5 text-xs">
          <span>总额 ¥{yuan2(order.total)}</span>
          <span>已收 ¥{yuan2(order.paid)}</span>
          <span className="font-bold text-orange-500">待收 ¥{yuan2(remain)}</span>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs text-gray-500">本次实收（支持分次收款，如先收定金）</label>
            <button className="text-xs font-medium text-wx hover:underline" onClick={() => setAmount(remain)}>
              收清剩余
            </button>
          </div>
          <MoneyInput value={amount} onChange={setAmount} placeholder="输入金额" />
        </div>
        <div>
          <label className="label">收款方式</label>
          <div className="flex flex-wrap gap-1.5">
            {PAY_METHODS.map((m) => (
              <button
                key={m}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  method === m ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200 bg-white text-gray-600'
                }`}
                onClick={() => setMethod(m)}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label">备注（可选）</label>
          <input className="input" placeholder="如：定金 / 尾款" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
    </Modal>
  )
}

/* ---------------- 批量结账弹窗 ---------------- */
function SettleModal({
  open,
  customer,
  onClose,
  onSaved
}: {
  open: boolean
  customer: Customer
  onClose: () => void
  onSaved: (msg: string) => void
}) {
  const [unpaid, setUnpaid] = useState(0)
  const [full, setFull] = useState(true)
  const [amount, setAmount] = useState<number | null>(null)
  const [method, setMethod] = useState('微信')
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!open) return
    run(() => api.customerStats(customer.id)).then((s) => {
      if (s) {
        setUnpaid(s.unpaid)
        setAmount(s.unpaid)
        setFull(true)
      }
    })
  }, [open, customer.id])

  const submit = async (): Promise<void> => {
    const r = await run(() => api.settleCustomer(customer.id, full ? null : amount, method, note.trim()))
    if (r) {
      if (r.count === 0) onSaved('该客户当前没有未结清订单')
      else onSaved(`已核销 ${r.count} 笔订单，共 ¥${yuan(r.used)}`)
    }
  }

  return (
    <Modal
      open={open}
      title={`批量结账 · ${customer.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn-primary" disabled={unpaid <= 0} onClick={submit}>
            确认核销
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-2xl bg-[#E8F9F0] px-3.5 py-2.5 text-xs text-[#059A4C]">
          当前待结算总金额：<strong className="tnum text-base">¥{yuan2(unpaid)}</strong>
          <div className="mt-0.5 text-[11px] text-gray-500">系统会按下单时间从早到晚依次核销未结清订单</div>
        </div>
        <div className="flex gap-2">
          <button className={`btn flex-1 border ${full ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200'}`} onClick={() => setFull(true)}>
            全部结清
          </button>
          <button className={`btn flex-1 border ${!full ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200'}`} onClick={() => setFull(false)}>
            收部分金额
          </button>
        </div>
        {!full && (
          <div>
            <label className="label">本次收款金额</label>
            <MoneyInput value={amount} onChange={setAmount} />
          </div>
        )}
        <div>
          <label className="label">收款方式</label>
          <div className="flex flex-wrap gap-1.5">
            {PAY_METHODS.map((m) => (
              <button
                key={m}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  method === m ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200 bg-white text-gray-600'
                }`}
                onClick={() => setMethod(m)}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label">备注（可选）</label>
          <input className="input" placeholder="如：月结打款" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
    </Modal>
  )
}

/* ---------------- 导出对账单弹窗 ---------------- */
function ExportModal({ open, customer, onClose }: { open: boolean; customer: Customer | null; onClose: () => void }) {
  const [scope, setScope] = useState<'current' | 'all'>(customer ? 'current' : 'all')
  const [month, setMonth] = useState(today().slice(0, 7))
  const [allTime, setAllTime] = useState(false)
  const [onlyUnpaid, setOnlyUnpaid] = useState(false)
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx')

  useEffect(() => {
    if (open) setScope(customer ? 'current' : 'all')
  }, [open, customer])

  const doExport = async (): Promise<void> => {
    const file = await run(
      () =>
        api.exportStatement({
          customerId: scope === 'current' && customer ? customer.id : null,
          month: allTime ? null : month || null,
          format,
          onlyUnpaid
        }),
      '对账单已导出'
    )
    if (file) onClose()
  }

  return (
    <Modal
      open={open}
      title="导出对账单"
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn-primary" onClick={doExport}>
            <Download size={14} /> 导出
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="label">客户范围</label>
          <div className="flex gap-2">
            {customer && (
              <button
                className={`btn flex-1 border ${scope === 'current' ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200'}`}
                onClick={() => setScope('current')}
              >
                {customer.name}
              </button>
            )}
            <button
              className={`btn flex-1 border ${scope === 'all' ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200'}`}
              onClick={() => setScope('all')}
            >
              全部客户
            </button>
          </div>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs text-gray-500">月份筛选</label>
            <label className="flex cursor-pointer items-center gap-1 text-xs text-gray-600">
              <input type="checkbox" checked={allTime} onChange={(e) => setAllTime(e.target.checked)} />
              不限时间
            </label>
          </div>
          <input type="month" className="input" disabled={allTime} value={month} onChange={(e) => setMonth(e.target.value)} />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
          <input type="checkbox" checked={onlyUnpaid} onChange={(e) => setOnlyUnpaid(e.target.checked)} />
          只导出未结清订单
        </label>
        <div>
          <label className="label">文件格式</label>
          <div className="flex gap-2">
            {(
              [
                ['xlsx', 'Excel (.xlsx)'],
                ['csv', 'CSV (.csv)']
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                className={`btn flex-1 border ${format === k ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200'}`}
                onClick={() => setFormat(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}
