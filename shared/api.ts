import type {
  AiExtractInput,
  AiExtractResult,
  AiSettings,
  Customer,
  CustomerListItem,
  CustomerStats,
  CustomerType,
  ExportInput,
  Followup,
  NewOrderInput,
  Note,
  Order,
  OrderStatus,
  PriceProduct,
  ReplyInput
} from './types'

export interface CustomerInput {
  name: string
  phone: string
  wechatName: string
  type: CustomerType
}

export interface ClipboardContent {
  text: string
  html: string
  imageDataUrl: string | null
}

export interface DesktopState {
  alwaysOnTop: boolean
  clipboardWatch: boolean
  wechatAutoWatch: boolean
  platform: string
}

export interface WeChatReadResult {
  supported: boolean
  connected: boolean
  processName: string
  chatTitle: string
  messages: string[]
  error?: string
}

/** 渲染进程可调用的全部后端方法（通过 IPC） */
export interface Api {
  customerList(query: string): CustomerListItem[]
  customerGet(id: number): Customer | null
  customerCreate(c: CustomerInput): Customer
  customerUpdate(id: number, c: CustomerInput): Customer
  customerRemove(id: number): void
  customerStats(id: number): CustomerStats

  noteList(customerId: number): Note[]
  noteAdd(customerId: number, content: string): void
  noteUpdate(id: number, content: string): void
  noteRemove(id: number): void

  followupList(customerId: number | null, includeDone: boolean): Followup[]
  followupAdd(customerId: number, content: string, dueDate: string): void
  followupToggle(id: number, done: boolean): void
  followupRemove(id: number): void

  orderList(customerId: number | null, tab: 'active' | 'history' | 'unpaid'): Order[]
  orderCreate(input: NewOrderInput): Order
  orderSetStatus(id: number, status: OrderStatus): void
  orderSetRemark(id: number, remark: string): void
  orderRemove(id: number): void
  paymentAdd(orderId: number, amount: number | null, method: string, note: string): void
  paymentRemove(paymentId: number): void
  settleCustomer(customerId: number, amount: number | null, method: string, note: string): { count: number; used: number }

  priceList(): PriceProduct[]
  priceSave(p: PriceProduct): PriceProduct
  priceRemove(id: number): void
  priceReset(): void
  pricePickFile(): Promise<{ fileName: string; text: string; imageDataUrl: string | null } | null>
  priceAiParse(input: AiExtractInput): Promise<Omit<PriceProduct, 'id' | 'enabled' | 'sort'>[]>
  priceBatchImport(items: Omit<PriceProduct, 'id' | 'enabled' | 'sort'>[], mode: 'append' | 'replace'): { added: number; updated: number }

  aiGetSettings(): AiSettings
  aiSaveSettings(s: { baseUrl: string; model: string; visionModel: string; replyStyle: string; apiKey?: string }): AiSettings
  aiTest(): Promise<string>
  aiExtract(input: AiExtractInput): Promise<AiExtractResult>
  aiReplies(input: ReplyInput): Promise<{ replies: string[]; fallback: boolean; error?: string }>

  clipboardRead(): ClipboardContent
  clipboardWrite(text: string): void
  clipboardSetWatch(on: boolean): DesktopState

  windowGetState(): DesktopState
  windowSetAlwaysOnTop(on: boolean): DesktopState
  windowSnapRight(): { snappedTo: 'wechat' | 'screen' }

  wechatSetAutoWatch(on: boolean): DesktopState
  wechatReadChat(): Promise<WeChatReadResult>
  wechatFillInput(text: string): Promise<{ ok: boolean; pasted: boolean; message: string }>

  exportStatement(input: ExportInput): Promise<string | null>
  backupDb(): Promise<string | null>
  openDataFolder(): void
  appInfo(): { version: string; dataPath: string }
}

export type ApiMethod = keyof Api
