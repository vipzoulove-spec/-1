import ExcelJS from 'exceljs'
import { writeFileSync } from 'fs'
import type { Order } from '@shared/types'

const STATUS: Record<string, string> = { active: '进行中', done: '已完成', cancelled: '已取消' }
const PAY: Record<string, string> = { unpaid: '未收款', partial: '部分收款', paid: '已结清' }
const y = (fen: number): number => Math.round(fen) / 100

interface Row {
  date: string
  orderNo: string
  customer: string
  item: string
  qty: number | string
  unitPrice: number | string
  amount: number | string
  orderTotal: number | string
  paid: number | string
  unpaid: number | string
  status: string
}

function rows(orders: Order[]): Row[] {
  const out: Row[] = []
  for (const o of orders) {
    o.items.forEach((it, idx) => {
      const first = idx === 0
      out.push({
        date: first ? o.createdAt.slice(0, 10) : '',
        orderNo: first ? o.orderNo : '',
        customer: first ? (o.customerName ?? '') : '',
        item: it.title,
        qty: it.quantity,
        unitPrice: y(it.unitPrice),
        amount: y(it.amount),
        orderTotal: first ? y(o.total) : '',
        paid: first ? y(o.paid) : '',
        unpaid: first ? y(o.total - o.paid) : '',
        status: first ? `${STATUS[o.status]}/${PAY[o.payStatus]}` : ''
      })
    })
  }
  return out
}

const HEADERS: [keyof Row, string, number][] = [
  ['date', '日期', 12],
  ['orderNo', '订单号', 13],
  ['customer', '客户', 14],
  ['item', '项目', 40],
  ['qty', '数量', 8],
  ['unitPrice', '单价(元)', 10],
  ['amount', '金额(元)', 11],
  ['orderTotal', '订单合计', 11],
  ['paid', '已收', 10],
  ['unpaid', '未收', 10],
  ['status', '状态', 14]
]

export async function exportStatement(
  file: string,
  format: 'xlsx' | 'csv',
  title: string,
  orders: Order[]
): Promise<void> {
  const data = rows(orders)
  const sum = orders.reduce((s, o) => s + o.total, 0)
  const paid = orders.reduce((s, o) => s + o.paid, 0)

  if (format === 'csv') {
    const esc = (v: unknown): string => {
      const s = String(v ?? '')
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const lines = [
      esc(title),
      HEADERS.map((h) => h[1]).join(','),
      ...data.map((r) => HEADERS.map((h) => esc(r[h[0]])).join(',')),
      '',
      `合计,,,,,,,${y(sum)},${y(paid)},${y(sum - paid)},`
    ]
    writeFileSync(file, '\uFEFF' + lines.join('\r\n'), 'utf8')
    return
  }

  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('对账单', { views: [{ state: 'frozen', ySplit: 2 }] })
  ws.columns = HEADERS.map(([key, , width]) => ({ key, width }))
  ws.mergeCells(1, 1, 1, HEADERS.length)
  const t = ws.getCell(1, 1)
  t.value = title
  t.font = { bold: true, size: 14 }
  t.alignment = { horizontal: 'center' }
  ws.getRow(1).height = 26
  const head = ws.getRow(2)
  HEADERS.forEach(([, label], i) => {
    const c = head.getCell(i + 1)
    c.value = label
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF07C160' } }
    c.alignment = { horizontal: 'center' }
  })
  data.forEach((r) => ws.addRow(r))
  const total = ws.addRow({ item: '合计', orderTotal: y(sum), paid: y(paid), unpaid: y(sum - paid) })
  total.font = { bold: true }
  ;['unitPrice', 'amount', 'orderTotal', 'paid', 'unpaid'].forEach((k) => {
    ws.getColumn(k).numFmt = '#,##0.00'
  })
  ws.eachRow((row, n) => {
    if (n < 2) return
    row.eachCell({ includeEmpty: true }, (c) => {
      c.border = {
        top: { style: 'thin', color: { argb: 'FFDDDDDD' } },
        bottom: { style: 'thin', color: { argb: 'FFDDDDDD' } },
        left: { style: 'thin', color: { argb: 'FFDDDDDD' } },
        right: { style: 'thin', color: { argb: 'FFDDDDDD' } }
      }
    })
  })
  await wb.xlsx.writeFile(file)
}
