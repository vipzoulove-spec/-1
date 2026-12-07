import { useCallback, useEffect, useState } from 'react'
import { ArrowLeftRight, UserPlus, X } from 'lucide-react'
import type { Customer } from '@shared/types'
import type { ClipboardContent, DesktopState } from '@shared/api'
import { api } from './api'
import { run, useStore } from './store'
import { CustomerForm, CustomerPickerModal, HeroStatsCard, TopDock } from './components/CustomerPanel'
import { QuoteWorkbench } from './components/QuoteWorkbench'
import { CustomerTabs } from './components/OrderPanel'
import { PricesTab, SettingsView } from './components/SettingsModal'
import { Toasts, confirmDialog } from './components/ui'

export default function App() {
  const { tab, setTab, customerId, setCustomer, loadProducts, desktop, setDesktop, setPendingCapture, version, bump, toast } = useStore()
  const [customer, setCustomerObj] = useState<Customer | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [newName, setNewName] = useState<string | null>(null)
  const [unmatchedWxTitle, setUnmatchedWxTitle] = useState<string | null>(null)

  useEffect(() => {
    loadProducts()
    run(() => api.windowGetState()).then((s) => s && setDesktop(s))

    const offState = window.bridge.on('desktop:state', (s) => setDesktop(s as DesktopState))
    const offClip = window.bridge.on('clipboard:captured', (c) => {
      setPendingCapture(c as ClipboardContent)
      setTab('ai')
    })
    const offWx = window.bridge.on('wechat:chat-changed', async (payload) => {
      const { chatTitle } = payload as { chatTitle: string }
      if (!chatTitle) return
      const list = await run(() => api.customerList(chatTitle))
      const exact = list?.find((c) => c.wechatName === chatTitle || c.name === chatTitle)
      if (exact) {
        setCustomer(exact.id)
        setUnmatchedWxTitle(null)
        toast(`已自动切换微信客户：${exact.name}`, 'info')
      } else {
        setUnmatchedWxTitle(chatTitle)
      }
    })
    return () => {
      offState()
      offClip()
      offWx()
    }
  }, [loadProducts, setDesktop, setPendingCapture, setTab, setCustomer, toast])

  const loadCustomer = useCallback(() => {
    if (!customerId) {
      setCustomerObj(null)
      return
    }
    run(() => api.customerGet(customerId)).then((c) => {
      if (c) setCustomerObj(c)
      else {
        setCustomerObj(null)
        setCustomer(null)
      }
    })
  }, [customerId, setCustomer])

  useEffect(() => {
    loadCustomer()
  }, [loadCustomer, version])

  const deleteCustomer = async (): Promise<void> => {
    if (!customer) return
    if (!confirmDialog(`确定删除客户「${customer.name}」？其全部订单、收款和备注都会一并删除。`)) return
    await run(() => api.customerRemove(customer.id), '客户已删除')
    setEditOpen(false)
    setCustomer(null)
    bump()
  }

  const toggleClipWatch = async (): Promise<void> => {
    const next = await run(() => api.clipboardSetWatch(!desktop.clipboardWatch))
    if (next) {
      setDesktop(next)
      toast(next.clipboardWatch ? '已开启剪贴板自动监听（微信里 Ctrl+C 自动识别）' : '已关闭剪贴板监听', 'info')
    }
  }

  const toggleWxWatch = async (): Promise<void> => {
    if (desktop.platform !== 'win32') {
      toast('自动识别微信聊天仅在 Windows 电脑版生效', 'info')
      return
    }
    const next = await run(() => api.wechatSetAutoWatch(!desktop.wechatAutoWatch))
    if (next) {
      setDesktop(next)
      toast(next.wechatAutoWatch ? '已开启微信聊天自动跟随切换' : '已关闭微信自动跟随', 'info')
    }
  }

  return (
    <div className="flex h-full flex-col bg-[#F5F7F9]">
      {/* 顶部翡翠绿弧形头部 + 悬浮胶囊导航 + 置顶/贴靠 */}
      <TopDock
        customer={customer}
        onSwitchCustomer={() => setPickerOpen(true)}
        onEditCustomer={() => setEditOpen(true)}
      />

      {/* 未绑定微信聊天快捷提示条 */}
      {unmatchedWxTitle && (
        <div className="mx-3 mt-2 flex items-center justify-between gap-2 rounded-2xl bg-[#E8F9F0] px-3 py-2 text-xs text-[#059A4C]">
          <span className="truncate">微信当前聊天：{unmatchedWxTitle}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              className="rounded-full bg-wx px-2.5 py-0.5 text-[11px] font-medium text-white"
              onClick={() => {
                setNewName(unmatchedWxTitle)
                setUnmatchedWxTitle(null)
              }}
            >
              建档
            </button>
            <button className="text-gray-400 hover:text-gray-600" onClick={() => setUnmatchedWxTitle(null)}>
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* 主内容滚动区 */}
      <main className="flex-1 overflow-y-auto px-3 pb-5">
        {tab === 'customer' && (
          <div className="space-y-3.5">
            {customer ? (
              <HeroStatsCard customer={customer} />
            ) : (
              <div className="card-hero mt-3 p-4 text-center">
                <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E8F9F0] text-wx">
                  <UserPlus size={20} />
                </div>
                <div className="text-[15px] font-bold text-gray-900">选择或新建一位客户</div>
                <div className="mt-1 text-xs text-gray-400">查看待结算欠款、备注习惯、跟进事项与历史订单</div>
                <div className="mt-3.5 flex gap-2">
                  <button className="btn-ghost flex-1" onClick={() => setPickerOpen(true)}>
                    选择客户
                  </button>
                  <button className="btn-primary flex-1" onClick={() => setNewName('')}>
                    新建客户
                  </button>
                </div>
              </div>
            )}

            <CustomerTabs customer={customer} />
          </div>
        )}

        {tab === 'ai' && (
          <div className="pt-3">
            <QuoteWorkbench customer={customer} />
          </div>
        )}

        {tab === 'prices' && (
          <div className="pt-3">
            <PricesTab />
          </div>
        )}

        {tab === 'settings' && (
          <div className="pt-3">
            <SettingsView />
          </div>
        )}
      </main>

      {/* 极简底部状态栏（仿 DOK：左侧切换客户，右侧自动监听开关） */}
      <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-gray-200/70 bg-white/95 px-3.5 py-2 backdrop-blur">
        <button
          className="inline-flex min-w-0 items-center gap-1 text-xs font-medium text-[#06A954] hover:underline"
          onClick={() => setPickerOpen(true)}
        >
          <ArrowLeftRight size={13} className="shrink-0" />
          <span className="truncate">{customer ? customer.name : '选择客户'}</span>
        </button>

        <div className="flex shrink-0 items-center gap-3">
          {desktop.platform === 'win32' && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-gray-600" title="自动跟随微信当前聊天切换客户">
              <span>跟随微信</span>
              <Switch on={desktop.wechatAutoWatch} onClick={toggleWxWatch} />
            </label>
          )}
          <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-gray-600" title="在微信里 Ctrl+C 自动捕获到算价舱">
            <span>自动识别</span>
            <Switch on={desktop.clipboardWatch} onClick={toggleClipWatch} />
          </label>
        </div>
      </footer>

      <Toasts />

      <CustomerPickerModal
        open={pickerOpen}
        currentId={customer?.id ?? null}
        onClose={() => setPickerOpen(false)}
        onSelect={(id) => setCustomer(id)}
        onCreateNew={(q) => setNewName(q)}
      />

      {customer && (
        <CustomerForm
          open={editOpen}
          customerId={customer.id}
          initial={{ name: customer.name, phone: customer.phone, wechatName: customer.wechatName, type: customer.type }}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false)
            loadCustomer()
          }}
          onDelete={deleteCustomer}
        />
      )}

      <CustomerForm
        open={newName !== null}
        initial={{ name: newName ?? '', phone: '', wechatName: newName ?? '', type: 'cash' }}
        onClose={() => setNewName(null)}
        onSaved={(c) => {
          setNewName(null)
          setCustomer(c.id)
        }}
      />
    </div>
  )
}

function Switch({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${on ? 'bg-wx' : 'bg-gray-300'}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
    </button>
  )
}
