// 纯函数算价引擎：AI 只负责识别规格，金额全部在这里按价目表计算。
import type { CalcResult, PriceProduct, QuoteLine, Variant } from './types'
import { yuan } from './types'

const fmtArea = (n: number): string => String(Math.round(n * 100) / 100)

export function findVariant(product: PriceProduct, variantId: string | null): Variant | null {
  if (variantId) {
    const v = product.variants.find((x) => x.id === variantId)
    if (v) return v
  }
  return product.variants.length === 1 ? product.variants[0] : null
}

export function lineTitle(product: PriceProduct | null, line: QuoteLine): string {
  if (!product) return line.spec.productName || '未匹配项目'
  const v = findVariant(product, line.variantId)
  const opts = product.options.filter((o) => line.optionIds.includes(o.id)).map((o) => o.name)
  const parts = [product.name, v && v.name !== product.name ? v.name : '', ...opts].filter(Boolean)
  let size = ''
  if (product.mode === 'area' && line.widthM && line.heightM) size = ` ${line.widthM}×${line.heightM}m`
  return `${parts.join(' ')}${size} ×${line.quantity}${product.unit}`
}

/** 计算基础价（未含加价项与起步价） */
function basePrice(
  product: PriceProduct,
  v: Variant,
  line: QuoteLine,
  steps: string[]
): { base: number; units: number } | { error: string } {
  const qty = line.quantity
  switch (product.mode) {
    case 'unit': {
      const base = v.price * qty
      steps.push(`单价 ¥${yuan(v.price)}/${product.unit} × ${qty}${product.unit} = ¥${yuan(base)}`)
      return { base, units: qty }
    }
    case 'area': {
      if (!line.widthM || !line.heightM || line.widthM <= 0 || line.heightM <= 0) {
        return { error: '请填写宽和高（米）' }
      }
      const area = line.widthM * line.heightM
      const billed = Math.max(area, product.minArea || 0)
      const totalArea = billed * qty
      const base = Math.round(v.price * totalArea)
      let s = `${line.widthM}m × ${line.heightM}m = ${fmtArea(area)}㎡`
      if (billed > area) s += `（不足 ${product.minArea}㎡ 按 ${product.minArea}㎡ 计）`
      steps.push(s)
      steps.push(`¥${yuan(v.price)}/㎡ × ${fmtArea(billed)}㎡ × ${qty}件 = ¥${yuan(base)}`)
      return { base, units: totalArea }
    }
    case 'pack': {
      const size = v.packSize && v.packSize > 0 ? v.packSize : 1
      const packs = Math.ceil(qty / size)
      const base = v.price * packs
      steps.push(`每盒 ${size}${product.unit} ¥${yuan(v.price)}，${qty}${product.unit} → ${packs}盒 = ¥${yuan(base)}`)
      return { base, units: qty }
    }
    case 'tier_total': {
      const tiers = [...(v.tiers ?? [])].filter((t) => t.qty > 0).sort((a, b) => a.qty - b.qty)
      if (tiers.length === 0) return { error: '该规格未设置数量阶梯' }
      const candidates = tiers.filter((t) => t.qty >= qty)
      if (candidates.length > 0) {
        // 取能覆盖数量的档位中最便宜的一档（防止价目表里出现“多印反而便宜”的情况算贵）
        const best = candidates.reduce((a, b) => (b.total < a.total ? b : a))
        const s = best.qty === qty ? `${qty}${product.unit} 档` : `${qty}${product.unit} 按 ${best.qty}${product.unit} 档计`
        steps.push(`${s} = ¥${yuan(best.total)}`)
        return { base: best.total, units: qty }
      }
      const top = tiers[tiers.length - 1]
      const base = Math.round((top.total / top.qty) * qty)
      steps.push(`超出最高档，按 ${top.qty}${product.unit} 档均价 ¥${yuan(top.total / top.qty)} × ${qty} = ¥${yuan(base)}`)
      return { base, units: qty }
    }
  }
}

export function calcLine(product: PriceProduct | null | undefined, line: QuoteLine): CalcResult {
  const steps: string[] = []
  const fail = (error: string): CalcResult => ({
    ok: false,
    error,
    amount: line.manualTotal ?? 0,
    unitPrice: 0,
    steps,
    title: lineTitle(product ?? null, line),
    manual: line.manualTotal != null
  })

  if (!product) {
    if (line.manualTotal != null) {
      return {
        ok: true,
        amount: line.manualTotal,
        unitPrice: line.quantity > 0 ? Math.round(line.manualTotal / line.quantity) : line.manualTotal,
        steps: ['未匹配价目表，使用手动总价'],
        title: lineTitle(null, line),
        manual: true
      }
    }
    return fail('未匹配到价目表品类，请手动选择')
  }
  if (!Number.isFinite(line.quantity) || line.quantity <= 0) return fail('数量必须大于 0')
  const v = findVariant(product, line.variantId)
  if (!v) return fail('请选择规格')

  const r = basePrice(product, v, line, steps)
  if ('error' in r) return fail(r.error)
  let amount = r.base

  const opts = product.options.filter((o) => line.optionIds.includes(o.id))
  for (const o of opts.filter((o) => o.type === 'multiplier')) {
    const next = Math.round(amount * o.value)
    steps.push(`${o.name} ×${o.value} → ¥${yuan(next)}`)
    amount = next
  }
  for (const o of opts.filter((o) => o.type === 'per_unit')) {
    const add = Math.round(o.value * r.units)
    const unit = product.mode === 'area' ? '㎡' : product.unit
    steps.push(`${o.name} +¥${yuan(o.value)}/${unit} × ${fmtArea(r.units)} = +¥${yuan(add)}`)
    amount += add
  }
  for (const o of opts.filter((o) => o.type === 'fixed')) {
    steps.push(`${o.name} +¥${yuan(o.value)}`)
    amount += o.value
  }

  const min = v.minCharge ?? product.minCharge
  if (min > 0) {
    if (amount < min) {
      steps.push(`不足起步价，按起步价 ¥${yuan(min)} 计`)
      amount = min
    } else {
      steps.push(`起步价 ¥${yuan(min)}（未触发）`)
    }
  }

  let manual = false
  if (line.manualTotal != null) {
    steps.push(`手动改总价：¥${yuan(amount)} → ¥${yuan(line.manualTotal)}`)
    amount = line.manualTotal
    manual = true
  } else if (line.manualUnitPrice != null) {
    const next = Math.round(line.manualUnitPrice * line.quantity)
    steps.push(`手动改单价 ¥${yuan(line.manualUnitPrice)} × ${line.quantity} = ¥${yuan(next)}`)
    amount = next
    manual = true
  }

  return {
    ok: true,
    amount,
    unitPrice: line.quantity > 0 ? Math.round(amount / line.quantity) : amount,
    steps,
    title: lineTitle(product, line),
    manual
  }
}

export function emptyLine(partial: Partial<QuoteLine> = {}): QuoteLine {
  return {
    key: Math.random().toString(36).slice(2, 10),
    productId: null,
    variantId: null,
    optionIds: [],
    quantity: 1,
    widthM: null,
    heightM: null,
    spec: { productName: '', size: '', material: '', process: [], deadline: '', note: '' },
    manualUnitPrice: null,
    manualTotal: null,
    ...partial
  }
}
