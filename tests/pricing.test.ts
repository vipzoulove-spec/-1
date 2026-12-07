import { describe, expect, it } from 'vitest'
import { calcLine, emptyLine } from '@shared/pricing'
import { SEED_PRODUCTS } from '@shared/seed'
import type { PriceProduct } from '@shared/types'

const products: PriceProduct[] = SEED_PRODUCTS.map((p, i) => ({ ...p, id: i + 1, enabled: true, sort: i }))
const byName = (n: string): PriceProduct => products.find((p) => p.name === n)!

describe('算价引擎', () => {
  it('单价 × 数量：彩色 A4 双面 100 张 = 200 元', () => {
    const r = calcLine(byName('数码彩色打印/复印'), emptyLine({ variantId: 'a4d', quantity: 100 }))
    expect(r.ok).toBe(true)
    expect(r.amount).toBe(20000)
  })

  it('面积：不足 1㎡ 按 1㎡ 计', () => {
    const p = byName('写真喷绘')
    const r = calcLine(p, emptyLine({ variantId: 'snbj', quantity: 2, widthM: 0.6, heightM: 0.9 }))
    expect(r.amount).toBe(12000) // 60 × 1 × 2
    const r2 = calcLine(p, emptyLine({ variantId: 'bjad', quantity: 1, widthM: 2, heightM: 1.5 }))
    expect(r2.amount).toBe(36000) // 120 × 3
  })

  it('面积：缺少尺寸时报错', () => {
    const r = calcLine(byName('写真喷绘'), emptyLine({ variantId: 'snbj', quantity: 1 }))
    expect(r.ok).toBe(false)
  })

  it('阶梯总价：向上取档，并取最便宜的可覆盖档', () => {
    const p = byName('铜版纸/双胶纸宣传彩页')
    expect(calcLine(p, emptyLine({ variantId: '210x280', quantity: 1000 })).amount).toBe(30000)
    expect(calcLine(p, emptyLine({ variantId: '210x280', quantity: 1500 })).amount).toBe(45000)
    // 210×140：500 张 200 元，但 1000 张只要 150 元 → 400 张按 150 元
    expect(calcLine(p, emptyLine({ variantId: '210x140', quantity: 400 })).amount).toBe(15000)
    // 超出最高档按均价
    expect(calcLine(p, emptyLine({ variantId: '210x280', quantity: 20000 })).amount).toBe(240000)
  })

  it('按盒：名片 150 张特种纸 = 2 盒 160 元', () => {
    const r = calcLine(byName('商务名片'), emptyLine({ variantId: 'special', quantity: 150 }))
    expect(r.amount).toBe(16000)
  })

  it('起步价：电脑打字不足 30 元按 30 元', () => {
    const r = calcLine(byName('其他服务'), emptyLine({ variantId: 'dz', quantity: 0.5 }))
    expect(r.amount).toBe(3000)
  })

  it('加价项：系数 + 每单位 + 固定', () => {
    const p: PriceProduct = {
      ...byName('数码黑白打印/复印'),
      options: [
        { id: 'm', name: '加厚纸', type: 'multiplier', value: 1.5 },
        { id: 'u', name: '覆膜', type: 'per_unit', value: 50 },
        { id: 'f', name: '加急', type: 'fixed', value: 2000 }
      ]
    }
    const r = calcLine(p, emptyLine({ variantId: 'a4s', quantity: 10, optionIds: ['m', 'u', 'f'] }))
    // 100×10=1000 → ×1.5=1500 → +50×10=500 → +2000 = 4000
    expect(r.amount).toBe(4000)
  })

  it('手动改价优先', () => {
    const p = byName('数码彩色打印/复印')
    expect(calcLine(p, emptyLine({ variantId: 'a4d', quantity: 100, manualTotal: 15000 })).amount).toBe(15000)
    expect(calcLine(p, emptyLine({ variantId: 'a4d', quantity: 100, manualUnitPrice: 120 })).amount).toBe(12000)
  })

  it('未匹配品类：无手动价时报错，有手动价时通过', () => {
    expect(calcLine(null, emptyLine({ quantity: 1 })).ok).toBe(false)
    expect(calcLine(null, emptyLine({ quantity: 1, manualTotal: 500 })).amount).toBe(500)
  })

  it('只有一个规格时自动选中', () => {
    expect(calcLine(byName('横幅'), emptyLine({ quantity: 6 })).amount).toBe(9000)
  })
})
