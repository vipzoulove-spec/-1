// 前后端共用类型。所有金额单位均为「分」（整数），避免浮点误差。

export type PricingMode = 'unit' | 'area' | 'tier_total' | 'pack'

export const PRICING_MODE_LABEL: Record<PricingMode, string> = {
  unit: '单价 × 数量',
  area: '按面积（㎡）',
  tier_total: '数量阶梯总价',
  pack: '按盒/按包'
}

export interface Tier {
  qty: number // 档位数量
  total: number // 该档总价（分）
}

export interface Variant {
  id: string
  name: string
  price: number // 单价（分）：unit=每单位，area=每㎡，pack=每盒
  minCharge?: number // 该规格起步价（分），覆盖品类起步价
  tiers?: Tier[] // tier_total 模式使用
  packSize?: number // pack 模式：每盒数量
}

export type OptionType = 'per_unit' | 'fixed' | 'multiplier'

export interface PriceOption {
  id: string
  name: string
  type: OptionType // per_unit：每单位加价（面积模式为每㎡）；fixed：整单固定加价；multiplier：系数
  value: number // per_unit/fixed 为分；multiplier 为倍数，如 1.6
}

export interface PriceProduct {
  id: number
  name: string
  category: string
  unit: string
  mode: PricingMode
  minCharge: number
  minArea: number // 面积模式：单件最小计费面积（㎡）
  variants: Variant[]
  options: PriceOption[]
  note: string
  enabled: boolean
  sort: number
}

/** AI 提取出的原始规格（展示用） */
export interface ExtractedSpec {
  productName: string
  size: string
  material: string
  process: string[]
  deadline: string
  note: string
}

/** 报价单的一行（可编辑） */
export interface QuoteLine {
  key: string
  productId: number | null
  variantId: string | null
  optionIds: string[]
  quantity: number
  widthM: number | null
  heightM: number | null
  spec: ExtractedSpec
  manualUnitPrice: number | null // 手动单价（分/单位）
  manualTotal: number | null // 手动总价（分）
}

export interface CalcResult {
  ok: boolean
  error?: string
  amount: number // 分
  unitPrice: number // 分（展示用，可能是均价）
  steps: string[]
  title: string // 例如：A4 彩色 双面 ×500张
  manual: boolean
}

export type CustomerType = 'monthly' | 'cash'
export const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = { monthly: '月结结算', cash: '现结' }

export interface Customer {
  id: number
  name: string
  phone: string
  wechatName: string
  type: CustomerType
  createdAt: string
}

export interface CustomerStats {
  unpaid: number
  lastMonth: number
  total: number
  daysSinceLastOrder: number | null
  orderCount: number
}

export interface CustomerListItem extends Customer {
  unpaid: number
}

export interface Note {
  id: number
  customerId: number
  content: string
  createdAt: string
  updatedAt: string
}

export interface Followup {
  id: number
  customerId: number
  customerName?: string
  content: string
  dueDate: string
  done: boolean
  doneAt: string | null
}

export type OrderStatus = 'active' | 'done' | 'cancelled'
export type PayStatus = 'unpaid' | 'partial' | 'paid'

export interface OrderItem {
  id: number
  orderId: number
  title: string
  quantity: number
  unitPrice: number
  amount: number
  detail: string[]
  spec: ExtractedSpec | null
}

export interface Payment {
  id: number
  orderId: number
  amount: number
  method: string
  note: string
  createdAt: string
}

export interface Order {
  id: number
  orderNo: string
  customerId: number
  customerName?: string
  status: OrderStatus
  total: number
  paid: number
  payStatus: PayStatus
  remark: string
  createdAt: string
  items: OrderItem[]
  payments: Payment[]
}

export interface NewOrderInput {
  customerId: number
  remark: string
  sourceText: string
  items: { title: string; quantity: number; unitPrice: number; amount: number; detail: string[]; spec: ExtractedSpec | null }[]
}

export interface AiSettings {
  baseUrl: string
  model: string
  visionModel: string
  replyStyle: string
  hasKey: boolean
}

export interface AiExtractInput {
  text: string
  imageDataUrl: string | null
}

export interface AiExtractItem {
  productId: number | null
  variantId: string | null
  optionIds: string[]
  quantity: number
  widthM: number | null
  heightM: number | null
  spec: ExtractedSpec
}

export interface AiExtractResult {
  items: AiExtractItem[]
  missing: string[]
  summary: string
}

export type ReplyTone = 'pro' | 'friendly' | 'brief'

export interface ReplyInput {
  customerName: string
  lines: { title: string; spec: ExtractedSpec; amount: number }[]
  total: number
  missing: string[]
  tone?: ReplyTone
}

export interface ExportInput {
  customerId: number | null
  month: string | null // YYYY-MM
  format: 'xlsx' | 'csv'
  onlyUnpaid: boolean
}

export const yuan = (fen: number): string => (fen / 100).toFixed(2).replace(/\.00$/, '')
export const yuan2 = (fen: number): string => (fen / 100).toFixed(2)
export const toFen = (y: number | string): number => Math.round(Number(y) * 100)
