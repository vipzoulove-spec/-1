import { useEffect, useMemo, useState, type ClipboardEvent } from 'react'
import {
  AlertCircle,
  ArrowUp,
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Plus,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import type { Customer, PriceProduct, QuoteLine, ReplyTone } from '@shared/types'
import { yuan2 } from '@shared/types'
import { calcLine, emptyLine, findVariant } from '@shared/pricing'
import { templateReplies } from '@shared/reply'
import { api } from '../api'
import { run, useStore } from '../store'
import { MoneyInput } from './ui'

function htmlTableToText(html: string): string | null {
  if (!/<table/i.test(html)) return null
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const rows = Array.from(doc.querySelectorAll('tr'))
  if (rows.length === 0) return null
  return rows
    .map((tr) =>
      Array.from(tr.querySelectorAll('th,td'))
        .map((c) => c.textContent?.trim().replace(/\s+/g, ' ') ?? '')
        .join(' | ')
    )
    .filter((line) => line.replace(/\|/g, '').trim())
    .join('\n')
}

const TONES: { id: ReplyTone; label: string }[] = [
  { id: 'pro', label: '专业' },
  { id: 'friendly', label: '亲切' },
  { id: 'brief', label: '简洁' }
]

/** 动态极光波形 SVG（模拟 DOK 智能识别舱视觉） */
function AuroraWave() {
  return (
    <svg viewBox="0 0 220 38" className="ai-wave mx-auto h-7 w-40" fill="none">
      <defs>
        <linearGradient id="g1" x1="0" y1="19" x2="220" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0" />
          <stop offset="28%" stopColor="#38BDF8" />
          <stop offset="52%" stopColor="#34E08A" />
          <stop offset="76%" stopColor="#A855F7" />
          <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="g2" x1="0" y1="19" x2="220" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
          <stop offset="40%" stopColor="#A855F7" stopOpacity="0.9" />
          <stop offset="65%" stopColor="#38BDF8" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#10C469" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M8 19 C55 19, 72 4, 110 4 C148 4, 165 19, 212 19 C165 19, 148 34, 110 34 C72 34, 55 19, 8 19 Z" fill="url(#g1)" opacity="0.28" />
      <path d="M16 19 C60 19, 78 9, 110 9 C142 9, 160 19, 204 19 C160 19, 142 29, 110 29 C78 29, 60 19, 16 19 Z" fill="url(#g2)" opacity="0.55" />
      <path d="M10 19 C65 19, 82 14, 110 14 C138 14, 155 19, 210 19" stroke="url(#g1)" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M10 19 C65 19, 82 24, 110 24 C138 24, 155 19, 210 19" stroke="url(#g2)" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

export function QuoteWorkbench({ customer }: { customer: Customer | null }) {
  const { products, bump, toast, setTab, desktop, pendingCapture, setPendingCapture } = useStore()
  const enabledProducts = useMemo(() => products.filter((p) => p.enabled), [products])
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  const [sourceText, setSourceText] = useState('')
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null)
  const [extracting, setExtracting] = useState(false)
  const [readingWx, setReadingWx] = useState(false)
  const [summary, setSummary] = useState('')
  const [missing, setMissing] = useState<string[]>([])
  const [lines, setLines] = useState<QuoteLine[]>([])
  const [orderRemark, setOrderRemark] = useState('')

  const [tone, setTone] = useState<ReplyTone>('friendly')
  const [replies, setReplies] = useState<string[]>([])
  const [replyIdx, setReplyIdx] = useState(0)
  const [replyLoading, setReplyLoading] = useState(false)
  const [replyNotice, setReplyNotice] = useState('')
  const [copied, setCopied] = useState(false)

  // 自动接收剪贴板监听捕获的内容
  useEffect(() => {
    if (!pendingCapture) return
    if (pendingCapture.imageDataUrl) {
      setImageDataUrl(pendingCapture.imageDataUrl)
      if (pendingCapture.text.trim()) setSourceText(pendingCapture.text.trim())
      toast('已自动捕获剪贴板截图，点「识别算价」即可解析', 'info')
    } else {
      const table = pendingCapture.html ? htmlTableToText(pendingCapture.html) : null
      const txt = table || pendingCapture.text.trim()
      if (txt) {
        setSourceText(txt)
        toast('已自动捕获剪贴板内容', 'info')
      }
    }
    setPendingCapture(null)
  }, [pendingCapture, setPendingCapture, toast])

  const calcs = useMemo(() => lines.map((l) => calcLine(l.productId ? productMap.get(l.productId) : null, l)), [lines, productMap])
  const allValid = lines.length > 0 && calcs.every((c) => c.ok)
  const totalAmount = useMemo(() => calcs.reduce((s, c) => s + (c.ok ? c.amount : 0), 0), [calcs])

  // 当所有项目有效且尚未手动调 AI 时，自动展示对应语气的本地预览话术
  const activeReply = useMemo(() => {
    if (replies.length > 0) return replies[replyIdx] ?? replies[0]
    if (!allValid) return ''
    return templateReplies({
      customerName: customer?.name ?? '',
      lines: lines.map((l, i) => ({ title: calcs[i].title, spec: l.spec, amount: calcs[i].amount })),
      total: totalAmount,
      missing,
      tone
    })[0]
  }, [replies, replyIdx, allValid, customer?.name, lines, calcs, totalAmount, missing, tone])

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>): void => {
    const items = Array.from(e.clipboardData.items)
    const imgItem = items.find((it) => it.type.startsWith('image/'))
    if (imgItem) {
      e.preventDefault()
      const file = imgItem.getAsFile()
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => setImageDataUrl(String(reader.result))
      reader.readAsDataURL(file)
      return
    }
    const html = e.clipboardData.getData('text/html')
    const tableText = html ? htmlTableToText(html) : null
    if (tableText) {
      e.preventDefault()
      setSourceText((prev) => (prev ? `${prev}\n${tableText}` : tableText))
    }
  }

  const pasteFromClipboard = async (): Promise<void> => {
    const clip = await run(() => api.clipboardRead())
    if (!clip) return
    if (clip.imageDataUrl) {
      setImageDataUrl(clip.imageDataUrl)
      if (clip.text.trim()) setSourceText(clip.text.trim())
      toast('已读入剪贴板图片', 'info')
      return
    }
    const table = clip.html ? htmlTableToText(clip.html) : null
    const txt = table || clip.text.trim()
    if (!txt) {
      toast('剪贴板为空', 'info')
      return
    }
    setSourceText(txt)
  }

  const doExtract = async (overrideText?: string, overrideImg?: string | null): Promise<void> => {
    const txt = overrideText !== undefined ? overrideText : sourceText
    const img = overrideImg !== undefined ? overrideImg : imageDataUrl
    if (!txt.trim() && !img) {
      toast('请先粘贴客户聊天文字、表格或截图', 'info')
      return
    }
    setExtracting(true)
    setReplies([])
    setReplyNotice('')
    try {
      const res = await run(() => api.aiExtract({ text: txt, imageDataUrl: img }))
      if (!res) return
      setSummary(res.summary)
      setMissing(res.missing)
      if (res.items.length === 0) {
        toast('未识别出印刷项目，可点左下角手动加项', 'info')
        return
      }
      setLines(
        res.items.map((it) =>
          emptyLine({
            productId: it.productId,
            variantId: it.variantId,
            optionIds: it.optionIds,
            quantity: it.quantity,
            widthM: it.widthM,
            heightM: it.heightM,
            spec: it.spec
          })
        )
      )
    } finally {
      setExtracting(false)
    }
  }

  /** 一键读取当前微信聊天记录并触发 AI 算价 */
  const readWeChatChat = async (): Promise<void> => {
    setReadingWx(true)
    try {
      const res = await run(() => api.wechatReadChat())
      if (!res) return
      if (!res.supported) {
        // macOS 预览模式下，自动填入一段模拟微信对话方便体验全流程
        const demo = '客户：老板在吗？上次那个 A4 彩色双面再印 300 张，另外做 1 块 1.2×0.8 米的背胶加 5mm 安迪板，明天下午能拿吗？'
        setSourceText(demo)
        toast('当前为 macOS 预览，已填入模拟微信聊天（Windows 版将直连微信读取）', 'info')
        return
      }
      if (!res.connected) {
        toast(res.error || '未检测到打开的微信窗口', 'err')
        return
      }
      if (res.messages.length === 0) {
        toast(`已连接微信${res.chatTitle ? `「${res.chatTitle}」` : ''}，但未读到文字消息（可在微信里 Ctrl+C 复制）`, 'info')
        return
      }
      const joined = (res.chatTitle ? `【微信聊天：${res.chatTitle}】\n` : '') + res.messages.join('\n')
      setSourceText(joined)
      toast(`已读取「${res.chatTitle || '当前聊天'}」最近 ${res.messages.length} 条消息，正在 AI 算价…`, 'info')
      await doExtract(joined, null)
    } finally {
      setReadingWx(false)
    }
  }

  const fillToWeChat = async (): Promise<void> => {
    if (!activeReply) return
    const r = await run(() => api.wechatFillInput(activeReply))
    if (r) toast(r.message, r.pasted ? 'ok' : 'info')
  }

  const updateLine = (key: string, patch: Partial<QuoteLine>): void => {
    setReplies([])
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }

  const removeLine = (key: string): void => {
    setReplies([])
    setLines((prev) => prev.filter((l) => l.key !== key))
  }

  const addManualLine = (): void => {
    const first = enabledProducts[0]
    setReplies([])
    setLines((prev) => [
      ...prev,
      emptyLine({
        productId: first?.id ?? null,
        variantId: first?.variants[0]?.id ?? null,
        quantity: 1
      })
    ])
  }

  const doAiReply = async (nextTone: ReplyTone = tone): Promise<void> => {
    if (!allValid) {
      toast('请先补全每项的规格和数量', 'info')
      return
    }
    setTone(nextTone)
    setReplyLoading(true)
    setReplyNotice('')
    try {
      const res = await run(() =>
        api.aiReplies({
          customerName: customer?.name ?? '',
          lines: lines.map((l, i) => ({ title: calcs[i].title, spec: l.spec, amount: calcs[i].amount })),
          total: totalAmount,
          missing,
          tone: nextTone
        })
      )
      if (!res) return
      setReplies(res.replies)
      setReplyIdx(0)
      if (res.error) setReplyNotice(res.error)
    } finally {
      setReplyLoading(false)
    }
  }

  const copyReply = async (): Promise<void> => {
    if (!activeReply) return
    await run(() => api.clipboardWrite(activeReply), '已复制回复，直接去微信粘贴即可')
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  const createOrder = async (): Promise<void> => {
    if (!customer) {
      toast('请先在底部或客户中心选择一位客户', 'info')
      return
    }
    if (!allValid) {
      toast('还有未完成算价的项目', 'info')
      return
    }
    const res = await run(
      () =>
        api.orderCreate({
          customerId: customer.id,
          remark: orderRemark.trim(),
          sourceText: sourceText.trim(),
          items: lines.map((l, i) => ({
            title: calcs[i].title,
            quantity: l.quantity,
            unitPrice: calcs[i].unitPrice,
            amount: calcs[i].amount,
            detail: calcs[i].steps,
            spec: l.spec
          }))
        }),
      `已生成订单 · ¥${yuan2(totalAmount)}`
    )
    if (res) {
      bump()
      clearAll()
      setTab('customer')
    }
  }

  const clearAll = (): void => {
    setSourceText('')
    setImageDataUrl(null)
    setSummary('')
    setMissing([])
    setLines([])
    setReplies([])
    setReplyNotice('')
    setOrderRemark('')
  }

  const allSpecPills = useMemo(() => {
    const out: string[] = []
    for (const l of lines) {
      if (l.spec.productName) out.push(l.spec.productName)
      if (l.spec.size) out.push(l.spec.size)
      if (l.spec.material) out.push(l.spec.material)
      out.push(...l.spec.process)
      if (l.spec.deadline) out.push(l.spec.deadline)
    }
    return Array.from(new Set(out))
  }, [lines])

  return (
    <div className="space-y-3">
      {/* 黑底霓虹极光 AI 万能识别舱 */}
      <div className={`ai-pod-wrap ${extracting ? 'busy' : ''}`}>
        <div className={`ai-pod-inner px-3.5 pb-3 pt-3.5 ${extracting ? 'ai-shimmer' : ''}`}>
          {/* 动态波形 + 状态提示 */}
          <div className="mb-2 text-center">
            <AuroraWave />
            <div className="mt-0.5 text-[11px] tracking-wide text-white/55">
              {extracting ? 'AI 正在拆解规格并匹配本店价目表…' : '粘贴图片、微信文字或表格，AI 自动识别算价'}
            </div>
          </div>

          {/* 透明输入区 */}
          <textarea
            rows={3}
            className="w-full resize-none rounded-xl bg-white/[0.06] px-3 py-2 text-[13px] leading-relaxed text-white/95 outline-none ring-1 ring-white/10 transition placeholder:text-white/35 focus:bg-white/[0.09] focus:ring-emerald-400/50"
            placeholder="例如：帮我印 500 张 A4 彩色双面，再来 2 块 1.2×0.8m 背胶+5mm安迪板，周五前要…"
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doExtract()
            }}
          />

          {/* 截图预览条 */}
          {imageDataUrl && (
            <div className="mt-2 flex items-center gap-2 rounded-xl bg-white/10 p-1.5 ring-1 ring-white/15">
              <img src={imageDataUrl} alt="截图" className="h-11 w-14 rounded-lg object-cover" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 text-xs font-medium text-white/90">
                  <ImageIcon size={12} className="text-emerald-400" /> 已附带截图
                </div>
                <div className="truncate text-[10.5px] text-white/50">将自动调用识图模型解析</div>
              </div>
              <button className="rounded-full p-1 text-white/60 hover:bg-white/15 hover:text-white" onClick={() => setImageDataUrl(null)}>
                <X size={13} />
              </button>
            </div>
          )}

          {/* 舱底工具栏 */}
          <div className="mt-2.5 flex items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <button
                disabled={readingWx || extracting}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-500/25 px-2.5 text-[11.5px] font-medium text-emerald-300 ring-1 ring-emerald-400/30 transition hover:bg-emerald-500/35 hover:text-white disabled:opacity-50"
                onClick={readWeChatChat}
                title={desktop.platform === 'win32' ? '自动读取当前微信聊天记录并 AI 算价' : '填入模拟微信聊天预览（Windows 版直连微信）'}
              >
                {readingWx ? <Loader2 size={12} className="animate-spin" /> : <MessageCircle size={12} />}
                读微信
              </button>
              <button
                className="inline-flex h-7 items-center gap-1 rounded-full bg-white/10 px-2.5 text-[11.5px] text-white/80 transition hover:bg-white/18 hover:text-white"
                onClick={pasteFromClipboard}
              >
                <ClipboardPaste size={12} /> 剪贴板
              </button>
              <button
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/18 hover:text-white"
                onClick={addManualLine}
                title="手动加一项"
              >
                <Plus size={13} />
              </button>
              {(sourceText || imageDataUrl || lines.length > 0) && (
                <button
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/65 transition hover:bg-white/18 hover:text-white"
                  title="清空"
                  onClick={clearAll}
                >
                  <RotateCcw size={12} />
                </button>
              )}
            </div>

            <button
              disabled={extracting}
              onClick={() => void doExtract()}
              title="AI 识别并算价 (Ctrl+Enter)"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#12CF6C] to-[#06B55A] px-3.5 text-xs font-semibold text-white shadow-[0_0_20px_rgba(16,196,105,0.55)] transition hover:brightness-110 active:scale-95 disabled:opacity-50"
            >
              {extracting ? <Loader2 size={14} className="animate-spin" /> : <ArrowUp size={14} strokeWidth={2.5} />}
              {extracting ? '识别中' : '识别算价'}
            </button>
          </div>
        </div>
      </div>

      {/* AI 整理 · 待核对标签卡（仿 DOK 右栏） */}
      {(summary || allSpecPills.length > 0 || missing.length > 0) && (
        <div className="card p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-800">
              <Sparkles size={13} className="text-wx" />
              <span>AI 整理</span>
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10.5px] font-normal text-gray-500">待核对</span>
            </div>
            <span className="text-[11px] text-gray-400">金额由本地价目表计算</span>
          </div>
          {summary && <div className="mb-2 text-xs leading-relaxed text-gray-600">{summary}</div>}
          {allSpecPills.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {allSpecPills.map((t, i) => (
                <span key={i} className="rounded-full border border-gray-200/80 bg-[#F8F9FB] px-2.5 py-1 text-[11.5px] text-gray-700">
                  {t}
                </span>
              ))}
            </div>
          )}
          {missing.length > 0 && (
            <div className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-amber-50/90 px-2.5 py-2 text-[11.5px] text-amber-800">
              <AlertCircle size={14} className="mt-0.5 shrink-0 text-amber-500" />
              <span>建议确认：{missing.join('、')}</span>
            </div>
          )}
        </div>
      )}

      {/* 算价明细卡片列表 */}
      {lines.length > 0 && (
        <div className="space-y-2.5">
          {lines.map((line, idx) => (
            <LineCard
              key={line.key}
              index={idx}
              line={line}
              calc={calcs[idx]}
              products={enabledProducts}
              product={line.productId ? productMap.get(line.productId) ?? null : null}
              onChange={(patch) => updateLine(line.key, patch)}
              onRemove={() => removeLine(line.key)}
            />
          ))}

          {/* 报价汇总 & 智能回复卡片（仿 DOK 智能回复区） */}
          <div className="card overflow-hidden">
            {/* 汇总顶条 */}
            <div className="flex items-center justify-between border-b border-gray-100 bg-gradient-to-r from-[#F4FBF7] to-white px-4 py-3">
              <div>
                <div className="text-[11.5px] text-gray-500">报价合计（{lines.length} 项）</div>
                <div className="tnum text-[24px] font-bold leading-tight text-gray-950">¥{yuan2(totalAmount)}</div>
              </div>
              <button className="btn-primary h-10 px-5" disabled={!allValid} onClick={createOrder}>
                <ReceiptText size={15} /> 生成订单
              </button>
            </div>

            {/* 订单备注 */}
            <div className="border-b border-gray-100 px-3.5 py-2.5">
              <input
                className="w-full bg-transparent text-xs text-gray-700 outline-none placeholder:text-gray-400"
                placeholder="添加订单备注（可选，如：周五下午自取、发顺丰）"
                value={orderRemark}
                onChange={(e) => setOrderRemark(e.target.value)}
              />
            </div>

            {/* 智能回复建议区 */}
            {allValid && (
              <div className="p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  {/* 语气三段胶囊（专业 / 亲切 / 简洁） */}
                  <div className="pill-track">
                    {TONES.map((t) => (
                      <button
                        key={t.id}
                        className={`pill-item px-2.5 py-0.5 text-[11.5px] ${tone === t.id ? 'pill-item-active' : ''}`}
                        onClick={() => {
                          setTone(t.id)
                          setReplies([])
                        }}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <button
                    className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-[11.5px] font-medium text-gray-700 transition hover:bg-gray-200/80 disabled:opacity-50"
                    disabled={replyLoading}
                    onClick={() => doAiReply(tone)}
                    title="让 AI 按当前语气润色报价回复"
                  >
                    {replyLoading ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} className="text-wx" />}
                    AI 润色
                  </button>
                </div>

                {replyNotice && <div className="mb-1.5 text-[11px] text-amber-600">{replyNotice}</div>}

                <div className="selectable whitespace-pre-wrap rounded-2xl bg-[#F6F8FA] p-3 text-[12.5px] leading-relaxed text-gray-800">
                  {activeReply}
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-1.5">
                  {replies.length > 1 ? (
                    <button
                      className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800"
                      onClick={() => setReplyIdx((i) => (i + 1) % replies.length)}
                    >
                      <RefreshCw size={12} /> 换一条 ({replyIdx + 1}/{replies.length})
                    </button>
                  ) : (
                    <span className="text-[11px] text-gray-400">金额已强校验</span>
                  )}
                  <div className="flex items-center gap-1.5">
                    <button className="btn-ghost h-8 px-3 text-xs" onClick={copyReply}>
                      {copied ? <Check size={13} className="text-wx" /> : <Copy size={13} />}
                      {copied ? '已复制' : '复制'}
                    </button>
                    <button className="btn-dark h-8 px-3.5 text-xs" onClick={fillToWeChat} title="自动粘贴到微信输入框（不会自动发送）">
                      <Send size={12} /> 填入微信
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 空状态快捷示例 */}
      {lines.length === 0 && !extracting && (
        <div className="card p-3.5">
          <div className="mb-2 text-xs font-semibold text-gray-700">快速试一试</div>
          <div className="space-y-1.5">
            {[
              '帮我印 500 张 A4 彩色双面，再做 2 盒特种纸名片今天拿',
              '要 2 块 1.2×0.8 米的背胶+5mm安迪板，加一个 80 款铝合金易拉宝',
              '1000 张 210×280 宣传彩页，外加简易排版'
            ].map((sample, i) => (
              <button
                key={i}
                className="block w-full rounded-xl bg-[#F6F8FA] px-3 py-2 text-left text-xs text-gray-600 transition hover:bg-[#E8F9F0] hover:text-[#059A4C]"
                onClick={() => setSourceText(sample)}
              >
                “{sample}”
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function LineCard({
  index,
  line,
  calc,
  products,
  product,
  onChange,
  onRemove
}: {
  index: number
  line: QuoteLine
  calc: ReturnType<typeof calcLine>
  products: PriceProduct[]
  product: PriceProduct | null
  onChange: (patch: Partial<QuoteLine>) => void
  onRemove: () => void
}) {
  const [showSteps, setShowSteps] = useState(true)
  const [showManual, setShowManual] = useState(false)
  const selectedVariant = product ? findVariant(product, line.variantId) : null

  const selectProduct = (pid: number | null): void => {
    const p = pid ? products.find((x) => x.id === pid) : null
    onChange({
      productId: pid,
      variantId: p?.variants[0]?.id ?? null,
      optionIds: [],
      manualUnitPrice: null,
      manualTotal: null
    })
  }

  const toggleOpt = (oid: string): void => {
    const has = line.optionIds.includes(oid)
    onChange({ optionIds: has ? line.optionIds.filter((x) => x !== oid) : [...line.optionIds, oid] })
  }

  return (
    <div className={`card p-3.5 ${calc.ok ? '' : 'ring-1 ring-red-300'}`}>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E8F9F0] text-[11px] font-bold text-[#059A4C]">
            {index + 1}
          </span>
          <span className="truncate font-semibold text-gray-900">{product?.name || line.spec.productName || '待选品类'}</span>
          {calc.manual && <span className="tag bg-orange-50 text-orange-600">已改价</span>}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {calc.ok && <span className="tnum text-[17px] font-bold text-gray-950">¥{yuan2(calc.amount)}</span>}
          <button className="icon-btn h-7 w-7 text-gray-400 hover:text-red-500" onClick={onRemove} title="删除此项">
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* 品类 & 规格 */}
      <div className="grid grid-cols-2 gap-2">
        <select
          className="input py-1.5 text-xs"
          value={line.productId ?? ''}
          onChange={(e) => selectProduct(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">-- 选择品类 --</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          className="input py-1.5 text-xs"
          disabled={!product}
          value={selectedVariant?.id ?? ''}
          onChange={(e) => onChange({ variantId: e.target.value || null })}
        >
          <option value="">-- 选择规格 --</option>
          {product?.variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </div>

      {/* 数量 & 宽高 */}
      <div className="mt-2 flex items-center gap-2">
        <div className="flex flex-1 items-center gap-1.5">
          <span className="shrink-0 text-xs text-gray-400">数量</span>
          <input
            type="number"
            min="0"
            step="any"
            className="input py-1.5 text-xs"
            value={line.quantity || ''}
            onChange={(e) => onChange({ quantity: Number(e.target.value) || 0 })}
          />
          <span className="shrink-0 text-xs text-gray-400">{product?.unit ?? '件'}</span>
        </div>

        {product?.mode === 'area' && (
          <div className="flex items-center gap-1">
            <input
              type="number"
              min="0"
              step="0.01"
              className="input w-16 py-1.5 text-xs"
              placeholder="宽m"
              value={line.widthM ?? ''}
              onChange={(e) => onChange({ widthM: e.target.value === '' ? null : Number(e.target.value) })}
            />
            <span className="text-xs text-gray-400">×</span>
            <input
              type="number"
              min="0"
              step="0.01"
              className="input w-16 py-1.5 text-xs"
              placeholder="高m"
              value={line.heightM ?? ''}
              onChange={(e) => onChange({ heightM: e.target.value === '' ? null : Number(e.target.value) })}
            />
          </div>
        )}
      </div>

      {/* 工艺加价项 */}
      {product && product.options.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {product.options.map((o) => {
            const on = line.optionIds.includes(o.id)
            return (
              <button
                key={o.id}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                  on ? 'border-wx bg-[#E8F9F0] text-[#059A4C]' : 'border-gray-200 bg-white text-gray-600'
                }`}
                onClick={() => toggleOpt(o.id)}
              >
                {o.name}
              </button>
            )
          })}
        </div>
      )}

      {/* 算价过程 */}
      {!calc.ok ? (
        <div className="mt-2.5 flex items-center gap-1.5 rounded-xl bg-red-50 px-2.5 py-2 text-xs text-red-600">
          <AlertCircle size={13} /> {calc.error}
        </div>
      ) : (
        showSteps && (
          <div className="mt-2.5 rounded-xl bg-[#F6F8FA] px-2.5 py-2 text-[11px] leading-relaxed text-gray-500">
            {calc.steps.map((s, i) => (
              <div key={i}>{s}</div>
            ))}
          </div>
        )
      )}

      {/* 底部操作微调 */}
      <div className="mt-2 flex items-center justify-between text-[11px]">
        <button className="flex items-center gap-0.5 text-gray-400 hover:text-gray-700" onClick={() => setShowSteps((v) => !v)}>
          <ChevronDown size={13} className={showSteps ? 'rotate-180' : ''} />
          {showSteps ? '隐藏明细' : '算价明细'}
        </button>
        <div className="flex items-center gap-2">
          {calc.manual && (
            <button className="text-orange-500 hover:underline" onClick={() => onChange({ manualUnitPrice: null, manualTotal: null })}>
              恢复自动
            </button>
          )}
          <button className="text-gray-400 hover:text-wx" onClick={() => setShowManual((v) => !v)}>
            {showManual || calc.manual ? '收起改价' : '微调价格'}
          </button>
        </div>
      </div>

      {(showManual || calc.manual) && (
        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-gray-100 pt-2">
          <div>
            <label className="mb-0.5 block text-[11px] text-gray-400">手动单价</label>
            <MoneyInput
              value={line.manualUnitPrice}
              placeholder="自动"
              onChange={(fen) => onChange({ manualUnitPrice: fen, manualTotal: null })}
            />
          </div>
          <div>
            <label className="mb-0.5 block text-[11px] text-gray-400">手动总价（优先）</label>
            <MoneyInput
              value={line.manualTotal}
              placeholder="自动"
              onChange={(fen) => onChange({ manualTotal: fen, manualUnitPrice: null })}
            />
          </div>
        </div>
      )}
    </div>
  )
}
