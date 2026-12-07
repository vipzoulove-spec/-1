import { create } from 'zustand'
import type { PriceProduct } from '@shared/types'
import type { ClipboardContent, DesktopState } from '@shared/api'
import { api, errMsg } from './api'

interface Toast {
  id: number
  msg: string
  type: 'ok' | 'err' | 'info'
}

export type MainTab = 'customer' | 'ai' | 'prices' | 'settings'

interface State {
  tab: MainTab
  setTab: (t: MainTab) => void
  customerId: number | null
  setCustomer: (id: number | null) => void
  products: PriceProduct[]
  loadProducts: () => Promise<void>
  desktop: DesktopState
  setDesktop: (d: DesktopState) => void
  pendingCapture: ClipboardContent | null
  setPendingCapture: (c: ClipboardContent | null) => void
  version: number // 数据变更计数，用于触发各面板刷新
  bump: () => void
  toasts: Toast[]
  toast: (msg: string, type?: Toast['type']) => void
}

export const useStore = create<State>((set, get) => ({
  tab: 'customer',
  setTab: (tab) => set({ tab }),
  customerId: Number(localStorage.getItem('customerId')) || null,
  setCustomer: (id) => {
    localStorage.setItem('customerId', id ? String(id) : '')
    set({ customerId: id })
  },
  products: [],
  loadProducts: async () => {
    try {
      set({ products: await api.priceList() })
    } catch (e) {
      get().toast(errMsg(e), 'err')
    }
  },
  desktop: { alwaysOnTop: false, clipboardWatch: false, wechatAutoWatch: false, platform: 'darwin' },
  setDesktop: (desktop) => set({ desktop }),
  pendingCapture: null,
  setPendingCapture: (pendingCapture) => set({ pendingCapture }),
  version: 0,
  bump: () => set((s) => ({ version: s.version + 1 })),
  toasts: [],
  toast: (msg, type = 'ok') => {
    const id = Date.now() + Math.random()
    set((s) => ({ toasts: [...s.toasts, { id, msg, type }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), type === 'err' ? 4500 : 2400)
  }
}))

/** 包装异步操作：出错自动弹提示 */
export async function run<T>(fn: () => Promise<T>, okMsg?: string): Promise<T | undefined> {
  const { toast } = useStore.getState()
  try {
    const r = await fn()
    if (okMsg) toast(okMsg)
    return r
  } catch (e) {
    toast(errMsg(e), 'err')
    return undefined
  }
}
