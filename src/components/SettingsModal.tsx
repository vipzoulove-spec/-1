import { useEffect, useState, type ClipboardEvent } from 'react'
import {
  CheckCircle2,
  Database,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import type { OptionType, PriceOption, PriceProduct, PricingMode, Variant } from '@shared/types'
import { PRICING_MODE_LABEL, yuan } from '@shared/types'
import { api } from '../api'
import { run, useStore } from '../store'
import { Modal, MoneyInput, confirmDialog } from './ui'

const AI_PRESETS = [
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', visionModel: '' },
  { name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', visionModel: 'qwen-vl-max' },
  { name: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', visionModel: 'gemini-2.5-flash' },
  { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', visionModel: 'gpt-4o-mini' }
]

export function SettingsView() {
  return (
    <div className="space-y-3">
      <AiTab />
      <DataTab />
    </div>
  )
}

/* ---------------- 1. 价目表管理 ---------------- */
function emptyProduct(): PriceProduct {
  return {
    id: 0,
    name: '',
    category: '其他',
    unit: '张',
    mode: 'unit',
    minCharge: 0,
    minArea: 0,
    variants: [{ id: 'v1', name: '标准', price: 100 }],
    options: [],
    note: '',
    enabled: true,
    sort: 99
  }
}

export function PricesTab() {
  const { products, loadProducts } = useStore()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<PriceProduct | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const filtered = products.filter(
    (p) => !q.trim() || p.name.includes(q.trim()) || p.category.includes(q.trim()) || p.variants.some((v) => v.name.includes(q.trim()))
  )

  const reset = async (): Promise<void> => {
    if (!confirmDialog('恢复默认价目表会覆盖你当前的全部价目表修改，确定吗？')) return
    await run(() => api.priceReset(), '已恢复默认价目表')
    await loadProducts()
  }

  return (
    <div className="space-y-2.5">
      <div className="flex gap-1.5">
        <input className="input flex-1" placeholder="搜索品类或规格…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-dark shrink-0 px-3 text-xs" onClick={() => setImportOpen(true)} title="上传或粘贴价目表图片/Excel，AI 自动导入">
          <Sparkles size={13} className="text-emerald-400" /> AI 导入
        </button>
        <button className="btn-primary shrink-0 px-3 text-xs" onClick={() => setEditing(emptyProduct())}>
          <Plus size={14} /> 新增
        </button>
      </div>

      <div className="space-y-2">
        {filtered.map((p) => (
          <div key={p.id} className={`card p-3 ${p.enabled ? '' : 'opacity-55'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-gray-900">{p.name}</span>
                  <span className="tag bg-gray-100 text-gray-500">{PRICING_MODE_LABEL[p.mode]}</span>
                  {p.minCharge > 0 && <span className="tag bg-amber-50 text-amber-700">起步 ¥{yuan(p.minCharge)}</span>}
                  {!p.enabled && <span className="tag bg-red-50 text-red-500">已停用</span>}
                </div>
                <div className="mt-1 flex flex-wrap gap-1 text-[11px] text-gray-500">
                  {p.variants.slice(0, 6).map((v) => (
                    <span key={v.id} className="rounded bg-gray-50 px-1.5 py-0.5">
                      {v.name}
                      {p.mode === 'tier_total'
                        ? ` (${v.tiers?.length ?? 0}档)`
                        : p.mode === 'pack'
                          ? ` ¥${yuan(v.price)}/${v.packSize ?? 100}${p.unit}`
                          : ` ¥${yuan(v.price)}`}
                    </span>
                  ))}
                  {p.variants.length > 6 && <span className="text-gray-400">+{p.variants.length - 6}项</span>}
                </div>
              </div>
              <button className="icon-btn shrink-0" onClick={() => setEditing(structuredClone(p))} title="编辑">
                <Pencil size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="pt-2 text-center">
        <button className="btn-ghost btn-sm text-gray-500" onClick={reset}>
          <RotateCcw size={13} /> 恢复内置默认价目表
        </button>
      </div>

      {editing && (
        <ProductEditor
          product={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null)
            await loadProducts()
          }}
        />
      )}

      <AiPriceImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={async () => {
          setImportOpen(false)
          await loadProducts()
        }}
      />
    </div>
  )
}

/* ---------------- AI 识别导入价目表弹窗 ---------------- */
type DraftProduct = Omit<PriceProduct, 'id' | 'enabled' | 'sort'>

function AiPriceImportModal({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  const { toast } = useStore()
  const [fileName, setFileName] = useState('')
  const [text, setText] = useState('')
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null)
  const [parsing, setParsing] = useState(false)
  const [items, setItems] = useState<DraftProduct[]>([])
  const [checked, setChecked] = useState<Record<number, boolean>>({})
  const [mode, setMode] = useState<'replace' | 'append'>('replace')

  const pickFile = async (): Promise<void> => {
    const f = await run(() => api.pricePickFile())
    if (!f) return
    setFileName(f.fileName)
    setText(f.text)
    setImageDataUrl(f.imageDataUrl)
    setItems([])
  }

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>): void => {
    const imgItem = Array.from(e.clipboardData.items).find((it) => it.type.startsWith('image/'))
    if (imgItem) {
      e.preventDefault()
      const file = imgItem.getAsFile()
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        setImageDataUrl(String(reader.result))
        setFileName('剪贴板截图')
      }
      reader.readAsDataURL(file)
    }
  }

  const doParse = async (): Promise<void> => {
    if (!text.trim() && !imageDataUrl) {
      toast('请先选择价目表图片/Excel，或粘贴价目表内容', 'info')
      return
    }
    setParsing(true)
    try {
      const list = await run(() => api.priceAiParse({ text, imageDataUrl }))
      if (!list) return
      if (list.length === 0) {
        toast('未识别出有效价格项目，请检查图片清晰度或换用识图模型', 'info')
        return
      }
      setItems(list)
      const map: Record<number, boolean> = {}
      list.forEach((_, i) => (map[i] = true))
      setChecked(map)
      toast(`已识别出 ${list.length} 个品类，请核对后导入`)
    } finally {
      setParsing(false)
    }
  }

  const selected = items.filter((_, i) => checked[i])

  const doImport = async (): Promise<void> => {
    if (selected.length === 0) return
    const r = await run(() => api.priceBatchImport(selected, mode))
    if (r) {
      toast(`导入完成：新增 ${r.added} 项，更新 ${r.updated} 项`)
      setFileName('')
      setText('')
      setImageDataUrl(null)
      setItems([])
      onImported()
    }
  }

  return (
    <Modal
      open={open}
      title="AI 智能导入价目表"
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            取消
          </button>
          {items.length > 0 ? (
            <button className="btn-primary" disabled={selected.length === 0} onClick={doImport}>
              确认导入 ({selected.length} 项)
            </button>
          ) : (
            <button className="btn-primary" disabled={parsing} onClick={doParse}>
              {parsing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {parsing ? 'AI 识别中…' : 'AI 识别价目表'}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <button className="btn-soft flex-1 text-xs" onClick={pickFile}>
            <Upload size={14} /> 选择文件（图片 / Excel / CSV）
          </button>
          {fileName && <span className="max-w-[140px] truncate text-xs text-gray-500">{fileName}</span>}
        </div>

        <textarea
          rows={3}
          className="input resize-none text-xs"
          placeholder="也可以直接在此粘贴价目表文字、Excel 表格，或 Ctrl+V 粘贴价目表截图…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={handlePaste}
        />

        {imageDataUrl && (
          <div className="relative overflow-hidden rounded-xl border border-gray-200 bg-gray-50 p-1.5">
            <img src={imageDataUrl} alt="价目表图片" className="max-h-36 w-full object-contain" />
            <button
              className="absolute right-2 top-2 rounded-full bg-black/60 p-1 text-white"
              onClick={() => {
                setImageDataUrl(null)
                setFileName('')
              }}
            >
              <X size={12} />
            </button>
            <div className="mt-1 flex items-center gap-1 text-[11px] text-gray-500">
              <ImageIcon size={12} /> 图片识别需要在「设置」里使用支持识图的模型
            </div>
          </div>
        )}

        {items.length > 0 && (
          <div className="space-y-2 border-t border-gray-100 pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-800">识别预览（可勾选）</span>
              <button className="text-xs text-wx hover:underline" disabled={parsing} onClick={doParse}>
                重新识别
              </button>
            </div>

            <div className="flex gap-2 text-xs">
              <button
                className={`btn btn-sm flex-1 border ${mode === 'replace' ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200'}`}
                onClick={() => setMode('replace')}
              >
                同名品类覆盖更新
              </button>
              <button
                className={`btn btn-sm flex-1 border ${mode === 'append' ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200'}`}
                onClick={() => setMode('append')}
              >
                全部追加导入
              </button>
            </div>

            <div className="max-h-60 space-y-1.5 overflow-y-auto">
              {items.map((p, idx) => (
                <label
                  key={idx}
                  className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 transition ${
                    checked[idx] ? 'border-wx/40 bg-[#F4FBF7]' : 'border-gray-100 bg-white opacity-60'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={!!checked[idx]}
                    onChange={(e) => setChecked({ ...checked, [idx]: e.target.checked })}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-gray-900">{p.name}</span>
                      <span className="tag bg-white text-gray-500">{PRICING_MODE_LABEL[p.mode]}</span>
                      <span className="text-[11px] text-gray-400">/{p.unit}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1 text-[11px] text-gray-500">
                      {p.variants.slice(0, 6).map((v) => (
                        <span key={v.id} className="rounded bg-white px-1.5 py-0.5">
                          {v.name}{' '}
                          {p.mode === 'tier_total'
                            ? `(${v.tiers?.length ?? 0}档)`
                            : p.mode === 'pack'
                              ? `¥${yuan(v.price)}/${v.packSize ?? 100}${p.unit}`
                              : `¥${yuan(v.price)}`}
                        </span>
                      ))}
                      {p.variants.length > 6 && <span className="text-gray-400">+{p.variants.length - 6}项</span>}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

function ProductEditor({ product, onClose, onSaved }: { product: PriceProduct; onClose: () => void; onSaved: () => void }) {
  const [p, setP] = useState<PriceProduct>(product)

  const save = async (): Promise<void> => {
    const r = await run(() => api.priceSave(p), '价目表已保存')
    if (r) onSaved()
  }

  const remove = async (): Promise<void> => {
    if (!confirmDialog(`确定删除品类「${p.name}」？`)) return
    await run(() => api.priceRemove(p.id), '已删除')
    onSaved()
  }

  const updateVariant = (idx: number, patch: Partial<Variant>): void => {
    setP((prev) => ({ ...prev, variants: prev.variants.map((v, i) => (i === idx ? { ...v, ...patch } : v)) }))
  }
  const addVariant = (): void => {
    const id = 'v' + Date.now().toString(36).slice(-4)
    setP((prev) => ({
      ...prev,
      variants: [
        ...prev.variants,
        {
          id,
          name: '',
          price: 0,
          packSize: prev.mode === 'pack' ? 100 : undefined,
          tiers: prev.mode === 'tier_total' ? [{ qty: 500, total: 20000 }] : undefined
        }
      ]
    }))
  }
  const removeVariant = (idx: number): void => {
    setP((prev) => ({ ...prev, variants: prev.variants.filter((_, i) => i !== idx) }))
  }

  const updateOption = (idx: number, patch: Partial<PriceOption>): void => {
    setP((prev) => ({ ...prev, options: prev.options.map((o, i) => (i === idx ? { ...o, ...patch } : o)) }))
  }
  const addOption = (): void => {
    const id = 'o' + Date.now().toString(36).slice(-4)
    setP((prev) => ({ ...prev, options: [...prev.options, { id, name: '', type: 'per_unit', value: 0 }] }))
  }
  const removeOption = (idx: number): void => {
    setP((prev) => ({ ...prev, options: prev.options.filter((_, i) => i !== idx) }))
  }

  return (
    <Modal
      open
      title={p.id > 0 ? `编辑品类 · ${p.name}` : '新增品类'}
      onClose={onClose}
      footer={
        <>
          {p.id > 0 && (
            <button className="btn-danger mr-auto" onClick={remove}>
              <Trash2 size={14} /> 删除
            </button>
          )}
          <button className="btn-ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn-primary" onClick={save}>
            <Save size={14} /> 保存
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">品类名称 *</label>
            <input className="input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
          </div>
          <div>
            <label className="label">分类</label>
            <input className="input" value={p.category} onChange={(e) => setP({ ...p, category: e.target.value })} />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="label">计价模式</label>
            <select className="input" value={p.mode} onChange={(e) => setP({ ...p, mode: e.target.value as PricingMode })}>
              {(Object.keys(PRICING_MODE_LABEL) as PricingMode[]).map((m) => (
                <option key={m} value={m}>
                  {PRICING_MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">单位</label>
            <input className="input" value={p.unit} onChange={(e) => setP({ ...p, unit: e.target.value })} placeholder="张/本/件" />
          </div>
          <div>
            <label className="label">起步价</label>
            <MoneyInput value={p.minCharge || null} onChange={(fen) => setP({ ...p, minCharge: fen ?? 0 })} placeholder="0" />
          </div>
        </div>

        {p.mode === 'area' && (
          <div>
            <label className="label">单件最小计费面积（㎡，例如不足 1 方按 1 方填 1）</label>
            <input
              type="number"
              step="0.1"
              min="0"
              className="input"
              value={p.minArea}
              onChange={(e) => setP({ ...p, minArea: Number(e.target.value) || 0 })}
            />
          </div>
        )}

        {/* 规格列表 */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-gray-700">规格与价格 *</label>
            <button className="btn-soft btn-sm" onClick={addVariant}>
              <Plus size={12} /> 加规格
            </button>
          </div>
          <div className="space-y-2">
            {p.variants.map((v, idx) => (
              <div key={v.id} className="rounded-lg border border-gray-200 bg-gray-50/70 p-2">
                <div className="flex items-center gap-1.5">
                  <input
                    className="input flex-1 py-1 text-xs"
                    placeholder="规格名（如 A4 双面）"
                    value={v.name}
                    onChange={(e) => updateVariant(idx, { name: e.target.value })}
                  />
                  {p.mode !== 'tier_total' && (
                    <MoneyInput
                      className="w-24"
                      value={v.price}
                      placeholder="单价"
                      onChange={(fen) => updateVariant(idx, { price: fen ?? 0 })}
                    />
                  )}
                  <button className="icon-btn h-7 w-7 text-gray-400 hover:text-red-500" onClick={() => removeVariant(idx)}>
                    <Trash2 size={13} />
                  </button>
                </div>

                {p.mode === 'pack' && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-500">
                    <span>每盒/每包数量：</span>
                    <input
                      type="number"
                      min="1"
                      className="input w-20 py-0.5 text-xs"
                      value={v.packSize ?? 100}
                      onChange={(e) => updateVariant(idx, { packSize: Number(e.target.value) || 1 })}
                    />
                    <span>{p.unit}</span>
                  </div>
                )}

                {p.mode === 'tier_total' && (
                  <div className="mt-1.5 space-y-1">
                    {(v.tiers ?? []).map((t, ti) => (
                      <div key={ti} className="flex items-center gap-1.5 text-xs">
                        <input
                          type="number"
                          className="input w-20 py-0.5 text-xs"
                          placeholder="数量"
                          value={t.qty}
                          onChange={(e) => {
                            const next = [...(v.tiers ?? [])]
                            next[ti] = { ...t, qty: Number(e.target.value) || 0 }
                            updateVariant(idx, { tiers: next })
                          }}
                        />
                        <span className="text-gray-400">{p.unit} → 总价</span>
                        <MoneyInput
                          className="w-24"
                          value={t.total}
                          onChange={(fen) => {
                            const next = [...(v.tiers ?? [])]
                            next[ti] = { ...t, total: fen ?? 0 }
                            updateVariant(idx, { tiers: next })
                          }}
                        />
                        <button
                          className="text-gray-400 hover:text-red-500"
                          onClick={() => updateVariant(idx, { tiers: (v.tiers ?? []).filter((_, j) => j !== ti) })}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                    <button
                      className="text-xs text-wx hover:underline"
                      onClick={() => updateVariant(idx, { tiers: [...(v.tiers ?? []), { qty: 1000, total: 10000 }] })}
                    >
                      + 添加阶梯档位
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 加价项 */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-gray-700">可选工艺/加价项</label>
            <button className="btn-ghost btn-sm" onClick={addOption}>
              <Plus size={12} /> 加工艺
            </button>
          </div>
          {p.options.length === 0 ? (
            <div className="text-xs text-gray-400">暂无（如覆膜、加急等可在此添加）</div>
          ) : (
            <div className="space-y-1.5">
              {p.options.map((o, idx) => (
                <div key={o.id} className="flex items-center gap-1.5">
                  <input
                    className="input flex-1 py-1 text-xs"
                    placeholder="名称（如覆亮膜）"
                    value={o.name}
                    onChange={(e) => updateOption(idx, { name: e.target.value })}
                  />
                  <select
                    className="input w-24 py-1 text-xs"
                    value={o.type}
                    onChange={(e) => updateOption(idx, { type: e.target.value as OptionType })}
                  >
                    <option value="per_unit">每件加价</option>
                    <option value="fixed">固定加价</option>
                    <option value="multiplier">系数(×)</option>
                  </select>
                  {o.type === 'multiplier' ? (
                    <input
                      type="number"
                      step="0.1"
                      className="input w-20 py-1 text-xs"
                      value={o.value}
                      onChange={(e) => updateOption(idx, { value: Number(e.target.value) || 1 })}
                    />
                  ) : (
                    <MoneyInput className="w-20" value={o.value} onChange={(fen) => updateOption(idx, { value: fen ?? 0 })} />
                  )}
                  <button className="icon-btn h-7 w-7 text-gray-400 hover:text-red-500" onClick={() => removeOption(idx)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="label">备注说明</label>
          <input className="input" value={p.note} onChange={(e) => setP({ ...p, note: e.target.value })} />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
          <input type="checkbox" checked={p.enabled} onChange={(e) => setP({ ...p, enabled: e.target.checked })} />
          启用该品类（停用后算价和 AI 识别不再使用）
        </label>
      </div>
    </Modal>
  )
}

/* ---------------- 2. AI 接口配置 ---------------- */
function AiTab() {
  const { toast } = useStore()
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [visionModel, setVisionModel] = useState('')
  const [replyStyle, setReplyStyle] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    run(() => api.aiGetSettings()).then((s) => {
      if (!s) return
      setBaseUrl(s.baseUrl)
      setModel(s.model)
      setVisionModel(s.visionModel)
      setReplyStyle(s.replyStyle)
      setHasKey(s.hasKey)
    })
  }, [])

  const save = async (): Promise<void> => {
    const payload: Parameters<typeof api.aiSaveSettings>[0] = { baseUrl, model, visionModel, replyStyle }
    if (apiKey.trim()) payload.apiKey = apiKey.trim()
    const s = await run(() => api.aiSaveSettings(payload), 'AI 设置已保存')
    if (s) {
      setHasKey(s.hasKey)
      setApiKey('')
    }
  }

  const test = async (): Promise<void> => {
    if (apiKey.trim()) await save()
    setTesting(true)
    try {
      const reply = await run(() => api.aiTest())
      if (reply) toast(`连接成功：${reply}`)
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="card space-y-3 p-3">
        <div>
          <label className="label">快速填入常用服务商</label>
          <div className="flex flex-wrap gap-1.5">
            {AI_PRESETS.map((p) => (
              <button
                key={p.name}
                className="btn-ghost btn-sm"
                onClick={() => {
                  setBaseUrl(p.baseUrl)
                  setModel(p.model)
                  setVisionModel(p.visionModel)
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="label">Base URL（OpenAI 兼容格式）</label>
          <input className="input" placeholder="https://api.deepseek.com/v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs text-gray-500">API Key（本地加密存储）</label>
            {hasKey && (
              <span className="flex items-center gap-1 text-[11px] text-wx-dark">
                <CheckCircle2 size={12} /> 已配置
              </span>
            )}
          </div>
          <input
            type="password"
            className="input"
            placeholder={hasKey ? '留空保持原有 Key 不变，输入新值可覆盖' : 'sk-...'}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">文本模型名称</label>
            <input className="input" placeholder="deepseek-chat" value={model} onChange={(e) => setModel(e.target.value)} />
          </div>
          <div>
            <label className="label">识图模型（可选）</label>
            <input className="input" placeholder="留空则用文本模型" value={visionModel} onChange={(e) => setVisionModel(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="label">报价回复话术风格提示词</label>
          <textarea rows={3} className="input resize-none" value={replyStyle} onChange={(e) => setReplyStyle(e.target.value)} />
        </div>

        <div className="flex gap-2 pt-1">
          <button className="btn-ghost flex-1" disabled={testing} onClick={test}>
            {testing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            测试连接
          </button>
          <button className="btn-primary flex-1" onClick={save}>
            <Save size={14} /> 保存设置
          </button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- 3. 数据备份 ---------------- */
function DataTab() {
  const [info, setInfo] = useState<{ version: string; dataPath: string } | null>(null)
  useEffect(() => {
    run(() => api.appInfo()).then((r) => r && setInfo(r))
  }, [])

  return (
    <div className="card space-y-3 p-3">
      <div>
        <div className="text-xs text-gray-500">本地数据库文件</div>
        <div className="selectable mt-1 break-all rounded-lg bg-gray-50 p-2 font-mono text-[11px] text-gray-600">
          {info?.dataPath ?? '…'}
        </div>
      </div>
      <div className="flex gap-2">
        <button className="btn-primary flex-1" onClick={() => run(() => api.backupDb(), '数据库已备份')}>
          <Database size={14} /> 一键备份数据库
        </button>
        <button className="btn-ghost" onClick={() => run(() => api.openDataFolder())}>
          <FolderOpen size={14} /> 打开目录
        </button>
      </div>
      <div className="border-t border-gray-100 pt-2 text-[11px] text-gray-400">
        当前版本 v{info?.version ?? '0.1.0'} · 所有客户、订单、价目表均仅保存在本机。
      </div>
    </div>
  )
}
