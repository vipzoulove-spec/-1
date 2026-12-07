import { z } from 'zod'
import type { AiExtractInput, AiExtractResult, PriceProduct, ReplyInput } from '@shared/types'
import { PRICING_MODE_LABEL, yuan } from '@shared/types'
import { replyHasTotal, templateReplies } from '@shared/reply'

export interface AiConfig {
  baseUrl: string
  apiKey: string
  model: string
  visionModel: string
  replyStyle: string
}

export const DEFAULT_REPLY_STYLE =
  '语气亲切、专业、简洁，像图文店老板在微信里回复熟客；可以用“您好～”开头；不要使用 Markdown；每条不超过 120 字。'

const TIMEOUT = 60_000

type Content = string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[]

async function chat(
  cfg: AiConfig,
  messages: { role: 'system' | 'user'; content: Content }[],
  opts: { json?: boolean; model?: string; maxTokens?: number } = {}
): Promise<string> {
  if (!cfg.apiKey) throw new Error('请先在「设置 → AI 接口」中填写 API Key')
  if (!cfg.baseUrl) throw new Error('请先在「设置 → AI 接口」中填写 Base URL')
  const url = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions'
  const send = async (useJson: boolean): Promise<Response> => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT)
    try {
      return await fetch(url, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({
          model: opts.model || cfg.model,
          messages,
          temperature: 0.2,
          ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
          ...(useJson ? { response_format: { type: 'json_object' } } : {})
        })
      })
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw new Error('AI 请求超时（60 秒），请检查网络或稍后重试')
      throw new Error(`无法连接 AI 服务：${(e as Error).message}`)
    } finally {
      clearTimeout(timer)
    }
  }
  let res = await send(!!opts.json)
  if (!res.ok && opts.json && res.status === 400) {
    // 部分服务商不支持 response_format，降级重试
    res = await send(false)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    const hint = res.status === 401 ? '（API Key 无效）' : res.status === 404 ? '（Base URL 或模型名称有误）' : ''
    throw new Error(`AI 接口返回错误 ${res.status}${hint}：${body.slice(0, 300)}`)
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
  const text = data.choices?.[0]?.message?.content
  if (!text) throw new Error('AI 没有返回内容')
  return text
}

function parseJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('AI 返回的不是 JSON')
  return JSON.parse(cleaned.slice(start, end + 1))
}

function catalogText(products: PriceProduct[]): string {
  return products
    .filter((p) => p.enabled)
    .map((p) => {
      const vs = p.variants.map((v) => `${v.id}=${v.name}`).join(' | ')
      const os = p.options.length ? `；加价项: ${p.options.map((o) => `${o.id}=${o.name}`).join(' | ')}` : ''
      const area = p.mode === 'area' ? '，需要宽高' : ''
      return `[${p.id}] ${p.name}（单位:${p.unit}，计价:${PRICING_MODE_LABEL[p.mode]}${area}）规格: ${vs}${os}`
    })
    .join('\n')
}

const num = z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().finite().nullable()).catch(null)
const str = z.preprocess((v) => (v == null ? '' : String(v)), z.string()).catch('')
const ItemSchema = z.object({
  product_id: num,
  variant_id: z.preprocess((v) => (v == null || v === '' ? null : String(v)), z.string().nullable()).catch(null),
  option_ids: z.array(z.coerce.string()).catch([]),
  product_name: str,
  size: str,
  material: str,
  process: z.preprocess((v) => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []), z.array(z.string())).catch([]),
  quantity: num,
  width_m: num,
  height_m: num,
  deadline: str,
  note: str
})
const ExtractSchema = z.object({
  items: z.array(ItemSchema).catch([]),
  missing: z.array(z.coerce.string()).catch([]),
  summary: str
})

export async function extractSpecs(cfg: AiConfig, products: PriceProduct[], input: AiExtractInput): Promise<AiExtractResult> {
  const system = `你是图文快印店的接单助手，负责把客户的微信消息/截图/表格整理成结构化规格。你只负责“听懂”，绝对不要计算或输出任何价格。

本店价目表品类（[品类ID] 名称 + 规格ID=规格名）：
${catalogText(products)}

规则：
1. 每个独立的产品输出一个 item。尽量把需求映射到上面的品类 ID 和规格 ID（必须原样使用列表里的 ID），无法确定则填 null。
2. 黑白/彩色、单面/双面、A4/A3 等信息用来选择对应规格；客户没说单双面时默认单面并在 missing 中提示确认。
3. quantity 为数字（张/本/套/盒内张数/米等，与品类单位一致）；名片按“张”数；客户没说数量时填 null 并在 missing 中提示。
4. 按面积计价的品类必须填写 width_m 和 height_m（单位：米，例如 60x160cm → 0.6 和 1.6）。
5. size/material/process/deadline 用简短中文原样记录客户的要求（process 为数组，如 ["双面","覆膜"]）。
6. missing 列出报价前还需要向客户确认的关键信息；summary 用一句话概括客户需求。
7. 只输出 JSON，格式：
{"items":[{"product_id":1,"variant_id":"a4d","option_ids":[],"product_name":"","size":"","material":"","process":[],"quantity":100,"width_m":null,"height_m":null,"deadline":"","note":""}],"missing":[],"summary":""}`

  const text = input.text.trim() || '（客户只发了图片，请从图片中识别需求）'
  const content: Content = input.imageDataUrl
    ? [
        { type: 'text', text: `客户内容：\n${text}` },
        { type: 'image_url', image_url: { url: input.imageDataUrl } }
      ]
    : `客户内容：\n${text}`

  const model = input.imageDataUrl ? cfg.visionModel || cfg.model : cfg.model
  let parsed: z.infer<typeof ExtractSchema> | null = null
  let lastErr: Error | null = null
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
    try {
      const raw = await chat(cfg, [{ role: 'system', content: system }, { role: 'user', content }], { json: true, model })
      parsed = ExtractSchema.parse(parseJson(raw))
    } catch (e) {
      lastErr = e as Error
      if (/API Key|Base URL|返回错误 4/.test(lastErr.message)) break
    }
  }
  if (!parsed) throw lastErr ?? new Error('AI 识别失败')

  // 校验 ID：AI 给出的品类/规格必须真实存在
  const byId = new Map(products.map((p) => [p.id, p]))
  return {
    summary: parsed.summary,
    missing: parsed.missing,
    items: parsed.items.map((it) => {
      const p = it.product_id != null ? byId.get(it.product_id) : undefined
      const variant = p?.variants.find((v) => v.id === it.variant_id)
      return {
        productId: p ? p.id : null,
        variantId: variant ? variant.id : null,
        optionIds: p ? it.option_ids.filter((id) => p.options.some((o) => o.id === id)) : [],
        quantity: it.quantity && it.quantity > 0 ? it.quantity : 1,
        widthM: it.width_m && it.width_m > 0 ? it.width_m : null,
        heightM: it.height_m && it.height_m > 0 ? it.height_m : null,
        spec: {
          productName: it.product_name,
          size: it.size,
          material: it.material,
          process: it.process,
          deadline: it.deadline,
          note: it.note
        }
      }
    })
  }
}

export async function generateReplies(cfg: AiConfig, input: ReplyInput): Promise<{ replies: string[]; fallback: boolean; error?: string }> {
  const fallback = templateReplies(input)
  if (!cfg.apiKey) return { replies: fallback, fallback: true, error: '未配置 API Key，已使用本地模板' }
  const totalStr = `¥${yuan(input.total)}`
  const toneHint =
    input.tone === 'pro'
      ? '本次优先使用【专业严谨】语气，条理清晰、用词规范。'
      : input.tone === 'brief'
        ? '本次优先使用【极简高效】语气，直奔规格和价格，尽量一两句话说清。'
        : '本次优先使用【亲切熟客】语气，自然热情、像微信里跟老客户聊天。'
  const system = `你是图文快印店老板，正在微信里给客户回复报价。
风格要求：${cfg.replyStyle || DEFAULT_REPLY_STYLE}
${toneHint}
硬性规则：
1. 价格只能使用我给出的金额，原样写出，不得自行计算、修改、四舍五入或打折。合计必须写成 ${totalStr}。
2. 简要复述规格让客户确认；如有待确认事项，礼貌地一并询问。
3. 输出 2 条不同风格的回复（第 1 条完整列明细，第 2 条更简短），只输出 JSON：{"replies":["...","..."]}`
  const user = JSON.stringify(
    {
      客户: input.customerName || '客户',
      项目: input.lines.map((l) => ({
        规格: l.title,
        尺寸: l.spec.size,
        材质: l.spec.material,
        工艺: l.spec.process.join('、'),
        交期: l.spec.deadline,
        金额: `¥${yuan(l.amount)}`
      })),
      合计: totalStr,
      待确认: input.missing
    },
    null,
    1
  )
  try {
    const raw = await chat(cfg, [{ role: 'system', content: system }, { role: 'user', content: user }], { json: true })
    const data = parseJson(raw) as { replies?: unknown }
    const list = Array.isArray(data.replies) ? data.replies.map(String).filter((s) => s.trim()) : []
    // 金额校验：不含正确合计金额的话术一律丢弃
    const valid = list.filter((r) => replyHasTotal(r, input.total)).slice(0, 2)
    if (valid.length === 0) return { replies: fallback, fallback: true, error: 'AI 话术中的金额与算价结果不一致，已改用本地模板' }
    return { replies: valid, fallback: false }
  } catch (e) {
    return { replies: fallback, fallback: true, error: `${(e as Error).message}（已使用本地模板）` }
  }
}

export async function testConnection(cfg: AiConfig): Promise<string> {
  const text = await chat(cfg, [{ role: 'user', content: '请只回复“连接成功”四个字' }], { maxTokens: 20 })
  return text.trim().slice(0, 50)
}

const ImportVariantSchema = z.object({
  name: str,
  price_yuan: num,
  min_charge_yuan: num,
  pack_size: num,
  tiers: z
    .array(
      z.object({
        qty: num,
        total_yuan: num
      })
    )
    .catch([])
})

const ImportOptionSchema = z.object({
  name: str,
  type: z.enum(['per_unit', 'fixed', 'multiplier']).catch('per_unit'),
  value: num
})

const ImportProductSchema = z.object({
  name: str,
  category: str,
  unit: str,
  mode: z.enum(['unit', 'area', 'tier_total', 'pack']).catch('unit'),
  min_charge_yuan: num,
  min_area: num,
  note: str,
  variants: z.array(ImportVariantSchema).catch([]),
  options: z.array(ImportOptionSchema).catch([])
})

const ImportSchema = z.object({
  products: z.array(ImportProductSchema).catch([])
})

const toFenSafe = (v: number | null | undefined): number => (v != null && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : 0)

/** AI 识别价目表（支持价目表图片、Excel 文本或粘贴文字） */
export async function parsePriceTable(
  cfg: AiConfig,
  input: AiExtractInput
): Promise<Omit<PriceProduct, 'id' | 'enabled' | 'sort'>[]> {
  const system = `你是图文快印店的价目表录入专家。请把用户提供的价目表（图片、Excel 表格或文字）精准整理成结构化 JSON。

计价模式 mode 说明（4 选 1）：
- "unit"：单价 × 数量（如打印/复印/装订/展架/过塑/排版/横幅按米）
- "area"：按面积㎡（如写真/喷绘/KT板/安迪板/车贴/灯布，不足一方按一方计则 min_area 填 1）
- "tier_total"：按数量阶梯整档总价（如宣传彩页 500张260元、1000张300元，把档位放进 tiers）
- "pack"：按盒/按包计价（如名片 100张/盒 80元 → pack_size=100, price_yuan=80）

规则：
1. 所有金额字段（price_yuan、min_charge_yuan、total_yuan）单位都是【元】（数字），不要带“元”字。
2. 同类项目合并为一个 product，不同规格放进 variants（例如“数码彩色打印”下有“A4 单面”“A4 双面”“A3 单面”“A3 双面”）。
3. 价格写成“50-100元”或“30元起”时，price_yuan 取起步价并在 note 中写明原备注。
4. 只输出 JSON，格式：
{"products":[{"name":"品类名称","category":"分类","unit":"张","mode":"unit","min_charge_yuan":0,"min_area":0,"note":"","variants":[{"name":"规格名","price_yuan":1.5,"min_charge_yuan":0,"pack_size":null,"tiers":[]}],"options":[{"name":"覆亮膜","type":"per_unit","value":0.2}]}]}`

  const text = input.text.trim() || '（请完整识别图片中的价目表内容，不要遗漏任何行）'
  const content: Content = input.imageDataUrl
    ? [
        { type: 'text', text: `请识别以下价目表：\n${text}` },
        { type: 'image_url', image_url: { url: input.imageDataUrl } }
      ]
    : `请识别以下价目表：\n${text}`

  const model = input.imageDataUrl ? cfg.visionModel || cfg.model : cfg.model
  const raw = await chat(cfg, [{ role: 'system', content: system }, { role: 'user', content }], { json: true, model })
  const parsed = ImportSchema.parse(parseJson(raw))

  return parsed.products
    .filter((p) => p.name.trim() && p.variants.length > 0)
    .map((p) => ({
      name: p.name.trim(),
      category: p.category.trim() || '导入品类',
      unit: p.unit.trim() || (p.mode === 'area' ? '件' : '张'),
      mode: p.mode,
      minCharge: toFenSafe(p.min_charge_yuan),
      minArea: p.min_area && p.min_area > 0 ? p.min_area : p.mode === 'area' ? 1 : 0,
      note: p.note.trim(),
      variants: p.variants
        .filter((v) => v.name.trim())
        .map((v, i) => ({
          id: `v${i + 1}_${Math.random().toString(36).slice(2, 5)}`,
          name: v.name.trim(),
          price: toFenSafe(v.price_yuan),
          ...(v.min_charge_yuan && v.min_charge_yuan > 0 ? { minCharge: toFenSafe(v.min_charge_yuan) } : {}),
          ...(p.mode === 'pack' ? { packSize: v.pack_size && v.pack_size > 0 ? Math.round(v.pack_size) : 100 } : {}),
          ...(p.mode === 'tier_total'
            ? {
                tiers: v.tiers
                  .filter((t) => t.qty && t.qty > 0 && t.total_yuan != null)
                  .map((t) => ({ qty: Math.round(t.qty!), total: toFenSafe(t.total_yuan) }))
              }
            : {})
        })),
      options: p.options
        .filter((o) => o.name.trim() && o.value != null)
        .map((o, i) => ({
          id: `o${i + 1}_${Math.random().toString(36).slice(2, 5)}`,
          name: o.name.trim(),
          type: o.type,
          value: o.type === 'multiplier' ? Number(o.value) : toFenSafe(o.value)
        }))
    }))
    .filter((p) => p.variants.length > 0)
}
