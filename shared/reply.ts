import type { ReplyInput } from './types'
import { yuan } from './types'

/** 本地模板话术（无需 AI，也用作 AI 失败时的兜底） */
export function templateReplies(input: ReplyInput): string[] {
  const lines = input.lines.map((l, i) => `${input.lines.length > 1 ? `${i + 1}. ` : ''}${l.title}：¥${yuan(l.amount)}`)
  const deadline = input.lines.map((l) => l.spec.deadline).find((d) => d)
  const total = `合计 ¥${yuan(input.total)}`
  const ask = input.missing.length ? `\n另外麻烦确认一下：${input.missing.join('、')}。` : ''
  const pro = [
    '您好，本次制作规格与报价明细如下：',
    ...lines,
    input.lines.length > 1 ? total : '',
    deadline ? `预计交期：${deadline}` : '',
    ask.trim(),
    '如无异议请发送印刷文件，确认后立即排单生产。'
  ]
    .filter(Boolean)
    .join('\n')
  const friendly = [
    '您好～跟您核对一下价格和规格哈：',
    ...lines,
    input.lines.length > 1 ? total : '',
    deadline ? `交期：${deadline}` : '',
    ask.trim(),
    '没问题的话发下文件，我这边马上给您安排～'
  ]
    .filter(Boolean)
    .join('\n')
  const brief = `${input.lines.map((l) => l.title).join('，')}，一共 ¥${yuan(input.total)}。${ask.trim()}确认的话发文件即可安排。`

  if (input.tone === 'pro') return [pro, brief]
  if (input.tone === 'brief') return [brief, friendly]
  return [friendly, pro]
}

/** 校验话术中是否包含正确的合计金额 */
export function replyHasTotal(text: string, total: number): boolean {
  const t = yuan(total)
  const t2 = (total / 100).toFixed(2)
  const norm = text.replace(/,/g, '')
  return norm.includes(t) || norm.includes(t2)
}
