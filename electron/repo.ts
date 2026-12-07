import type { DB } from './db'
import { seedProducts } from './db'
import type {
  Customer,
  CustomerListItem,
  CustomerStats,
  CustomerType,
  Followup,
  NewOrderInput,
  Note,
  Order,
  OrderItem,
  OrderStatus,
  Payment,
  PriceProduct
} from '@shared/types'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>

const PAID_SQL = '(SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.order_id = o.id)'

const toCustomer = (r: Row): Customer => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  wechatName: r.wechat_name,
  type: r.type as CustomerType,
  createdAt: r.created_at
})

export function createRepo(db: DB) {
  /* ---------------- 客户 ---------------- */
  const customers = {
    list(query: string): CustomerListItem[] {
      const q = `%${query.trim()}%`
      const rows = db
        .prepare(
          `SELECT c.*,
             COALESCE((SELECT SUM(o.total - ${PAID_SQL}) FROM orders o WHERE o.customer_id = c.id AND o.status != 'cancelled'),0) AS unpaid,
             COALESCE((SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id), c.created_at) AS last_at
           FROM customers c
           WHERE c.name LIKE @q OR c.phone LIKE @q OR c.wechat_name LIKE @q
           ORDER BY last_at DESC LIMIT 200`
        )
        .all({ q }) as Row[]
      return rows.map((r) => ({ ...toCustomer(r), unpaid: r.unpaid }))
    },
    get(id: number): Customer | null {
      const r = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as Row | undefined
      return r ? toCustomer(r) : null
    },
    create(c: { name: string; phone?: string; wechatName?: string; type?: CustomerType }): Customer {
      const name = c.name.trim()
      if (!name) throw new Error('客户名称不能为空')
      const info = db
        .prepare('INSERT INTO customers (name, phone, wechat_name, type) VALUES (?, ?, ?, ?)')
        .run(name, c.phone ?? '', c.wechatName ?? '', c.type ?? 'cash')
      return customers.get(Number(info.lastInsertRowid))!
    },
    update(id: number, c: { name: string; phone: string; wechatName: string; type: CustomerType }): Customer {
      if (!c.name.trim()) throw new Error('客户名称不能为空')
      db.prepare('UPDATE customers SET name = ?, phone = ?, wechat_name = ?, type = ? WHERE id = ?').run(
        c.name.trim(),
        c.phone,
        c.wechatName,
        c.type,
        id
      )
      return customers.get(id)!
    },
    remove(id: number): void {
      db.prepare('DELETE FROM customers WHERE id = ?').run(id)
    },
    stats(id: number): CustomerStats {
      const r = db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total - ${PAID_SQL} END),0) AS unpaid,
             COALESCE(SUM(CASE WHEN o.status != 'cancelled' AND o.created_at >= datetime('now','localtime','-1 month') THEN o.total END),0) AS last_month,
             COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total END),0) AS total,
             MAX(CASE WHEN o.status != 'cancelled' THEN o.created_at END) AS last_at,
             SUM(CASE WHEN o.status != 'cancelled' THEN 1 ELSE 0 END) AS cnt
           FROM orders o WHERE o.customer_id = ?`
        )
        .get(id) as Row
      let days: number | null = null
      if (r.last_at) {
        const d = db
          .prepare(`SELECT CAST(julianday(date('now','localtime')) - julianday(date(?)) AS INTEGER) AS d`)
          .get(r.last_at) as Row
        days = d.d
      }
      return { unpaid: r.unpaid, lastMonth: r.last_month, total: r.total, daysSinceLastOrder: days, orderCount: r.cnt ?? 0 }
    }
  }

  /* ---------------- 备注 ---------------- */
  const toNote = (r: Row): Note => ({
    id: r.id,
    customerId: r.customer_id,
    content: r.content,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  })
  const notes = {
    list(customerId: number): Note[] {
      return (db.prepare('SELECT * FROM notes WHERE customer_id = ? ORDER BY id DESC').all(customerId) as Row[]).map(toNote)
    },
    add(customerId: number, content: string): void {
      if (!content.trim()) throw new Error('备注不能为空')
      db.prepare('INSERT INTO notes (customer_id, content) VALUES (?, ?)').run(customerId, content.trim())
    },
    update(id: number, content: string): void {
      db.prepare(`UPDATE notes SET content = ?, updated_at = datetime('now','localtime') WHERE id = ?`).run(content.trim(), id)
    },
    remove(id: number): void {
      db.prepare('DELETE FROM notes WHERE id = ?').run(id)
    }
  }

  /* ---------------- 待跟进 ---------------- */
  const followups = {
    list(customerId: number | null, includeDone: boolean): Followup[] {
      const rows = db
        .prepare(
          `SELECT f.*, c.name AS customer_name FROM followups f JOIN customers c ON c.id = f.customer_id
           WHERE (@cid IS NULL OR f.customer_id = @cid) AND (@all = 1 OR f.done = 0)
           ORDER BY f.done ASC, f.due_date ASC, f.id DESC LIMIT 300`
        )
        .all({ cid: customerId, all: includeDone ? 1 : 0 }) as Row[]
      return rows.map((r) => ({
        id: r.id,
        customerId: r.customer_id,
        customerName: r.customer_name,
        content: r.content,
        dueDate: r.due_date,
        done: !!r.done,
        doneAt: r.done_at
      }))
    },
    add(customerId: number, content: string, dueDate: string): void {
      if (!content.trim()) throw new Error('跟进内容不能为空')
      db.prepare('INSERT INTO followups (customer_id, content, due_date) VALUES (?, ?, ?)').run(customerId, content.trim(), dueDate)
    },
    toggle(id: number, done: boolean): void {
      db.prepare(`UPDATE followups SET done = ?, done_at = CASE WHEN ? = 1 THEN datetime('now','localtime') END WHERE id = ?`).run(
        done ? 1 : 0,
        done ? 1 : 0,
        id
      )
    },
    remove(id: number): void {
      db.prepare('DELETE FROM followups WHERE id = ?').run(id)
    }
  }

  /* ---------------- 订单 ---------------- */
  const loadOrders = (where: string, params: Row): Order[] => {
    const rows = db
      .prepare(
        `SELECT o.*, c.name AS customer_name, ${PAID_SQL} AS paid FROM orders o JOIN customers c ON c.id = o.customer_id
         WHERE ${where} ORDER BY o.created_at DESC, o.id DESC LIMIT 500`
      )
      .all(params) as Row[]
    if (rows.length === 0) return []
    const ids = rows.map((r) => r.id)
    const ph = ids.map(() => '?').join(',')
    const items = db.prepare(`SELECT * FROM order_items WHERE order_id IN (${ph}) ORDER BY id`).all(...ids) as Row[]
    const pays = db.prepare(`SELECT * FROM payments WHERE order_id IN (${ph}) ORDER BY id`).all(...ids) as Row[]
    return rows.map((r) => {
      const paid = r.paid as number
      return {
        id: r.id,
        orderNo: r.order_no,
        customerId: r.customer_id,
        customerName: r.customer_name,
        status: r.status as OrderStatus,
        total: r.total,
        paid,
        payStatus: paid <= 0 ? 'unpaid' : paid >= r.total ? 'paid' : 'partial',
        remark: r.remark,
        createdAt: r.created_at,
        items: items
          .filter((i) => i.order_id === r.id)
          .map(
            (i): OrderItem => ({
              id: i.id,
              orderId: i.order_id,
              title: i.title,
              quantity: i.quantity,
              unitPrice: i.unit_price,
              amount: i.amount,
              detail: JSON.parse(i.detail_json || '[]'),
              spec: i.spec_json ? JSON.parse(i.spec_json) : null
            })
          ),
        payments: pays
          .filter((p) => p.order_id === r.id)
          .map(
            (p): Payment => ({
              id: p.id,
              orderId: p.order_id,
              amount: p.amount,
              method: p.method,
              note: p.note,
              createdAt: p.created_at
            })
          )
      }
    })
  }

  const orderPaid = (orderId: number): { total: number; paid: number } => {
    const r = db.prepare(`SELECT o.total, ${PAID_SQL} AS paid FROM orders o WHERE o.id = ?`).get(orderId) as Row | undefined
    if (!r) throw new Error('订单不存在')
    return { total: r.total, paid: r.paid }
  }

  const orders = {
    list(customerId: number | null, tab: 'active' | 'history' | 'unpaid'): Order[] {
      const cond =
        tab === 'active'
          ? `o.status = 'active'`
          : tab === 'history'
            ? `o.status IN ('done','cancelled')`
            : `o.status != 'cancelled' AND o.total > ${PAID_SQL}`
      return loadOrders(`(@cid IS NULL OR o.customer_id = @cid) AND ${cond}`, { cid: customerId })
    },
    get(id: number): Order | null {
      return loadOrders('o.id = @id', { id })[0] ?? null
    },
    create(input: NewOrderInput): Order {
      if (input.items.length === 0) throw new Error('订单没有项目')
      const total = input.items.reduce((s, i) => s + Math.round(i.amount), 0)
      const prefix = (db.prepare(`SELECT strftime('%y%m%d','now','localtime') AS p`).get() as Row).p as string
      const n = (db.prepare('SELECT COUNT(*) AS n FROM orders WHERE order_no LIKE ?').get(`${prefix}-%`) as Row).n as number
      let id = 0
      db.transaction(() => {
        let seq = n + 1
        let no = `${prefix}-${String(seq).padStart(3, '0')}`
        while (db.prepare('SELECT 1 FROM orders WHERE order_no = ?').get(no)) {
          seq += 1
          no = `${prefix}-${String(seq).padStart(3, '0')}`
        }
        const info = db
          .prepare('INSERT INTO orders (order_no, customer_id, total, remark, source_text) VALUES (?, ?, ?, ?, ?)')
          .run(no, input.customerId, total, input.remark, input.sourceText)
        id = Number(info.lastInsertRowid)
        const ins = db.prepare(
          'INSERT INTO order_items (order_id, title, quantity, unit_price, amount, detail_json, spec_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        for (const it of input.items) {
          ins.run(
            id,
            it.title,
            it.quantity,
            Math.round(it.unitPrice),
            Math.round(it.amount),
            JSON.stringify(it.detail),
            it.spec ? JSON.stringify(it.spec) : null
          )
        }
      })()
      return orders.get(id)!
    },
    setStatus(id: number, status: OrderStatus): void {
      db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id)
    },
    setRemark(id: number, remark: string): void {
      db.prepare('UPDATE orders SET remark = ? WHERE id = ?').run(remark, id)
    },
    remove(id: number): void {
      db.prepare('DELETE FROM orders WHERE id = ?').run(id)
    },
    /** 登记一笔收款（支持部分收款）。amount 为 null 时收清剩余。 */
    addPayment(orderId: number, amount: number | null, method: string, note: string): void {
      const { total, paid } = orderPaid(orderId)
      const remain = total - paid
      const amt = amount == null ? remain : Math.round(amount)
      if (amt <= 0) throw new Error('收款金额必须大于 0')
      if (amt > remain) throw new Error(`收款金额超过未收金额 ¥${(remain / 100).toFixed(2)}`)
      db.prepare('INSERT INTO payments (order_id, amount, method, note) VALUES (?, ?, ?, ?)').run(orderId, amt, method, note)
    },
    removePayment(paymentId: number): void {
      db.prepare('DELETE FROM payments WHERE id = ?').run(paymentId)
    },
    /** 批量结账：按下单时间从早到晚依次核销。amount 为 null 时全部结清。返回核销的订单数。 */
    settleCustomer(customerId: number, amount: number | null, method: string, note: string): { count: number; used: number } {
      const list = orders.list(customerId, 'unpaid').sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)
      let left = amount == null ? Infinity : Math.round(amount)
      if (left <= 0) throw new Error('收款金额必须大于 0')
      let count = 0
      let used = 0
      const ins = db.prepare('INSERT INTO payments (order_id, amount, method, note) VALUES (?, ?, ?, ?)')
      db.transaction(() => {
        for (const o of list) {
          if (left <= 0) break
          const remain = o.total - o.paid
          const pay = Math.min(remain, left)
          if (pay <= 0) continue
          ins.run(o.id, pay, method, note || '批量结账')
          left -= pay
          used += pay
          count += 1
        }
      })()
      return { count, used }
    }
  }

  /* ---------------- 价目表 ---------------- */
  const toProduct = (r: Row): PriceProduct => ({
    id: r.id,
    name: r.name,
    category: r.category,
    unit: r.unit,
    mode: r.mode,
    minCharge: r.min_charge,
    minArea: r.min_area,
    variants: JSON.parse(r.variants_json || '[]'),
    options: JSON.parse(r.options_json || '[]'),
    note: r.note,
    enabled: !!r.enabled,
    sort: r.sort
  })
  const prices = {
    list(): PriceProduct[] {
      return (db.prepare('SELECT * FROM price_products ORDER BY sort, id').all() as Row[]).map(toProduct)
    },
    save(p: PriceProduct): PriceProduct {
      if (!p.name.trim()) throw new Error('品类名称不能为空')
      if (p.variants.length === 0) throw new Error('至少需要一个规格')
      const ids = new Set<string>()
      for (const v of p.variants) {
        if (!v.name.trim()) throw new Error('规格名称不能为空')
        if (ids.has(v.id)) throw new Error(`规格 ID 重复：${v.id}`)
        ids.add(v.id)
      }
      const params = {
        name: p.name.trim(),
        category: p.category,
        unit: p.unit || '件',
        mode: p.mode,
        minCharge: Math.round(p.minCharge || 0),
        minArea: p.minArea || 0,
        variants: JSON.stringify(p.variants),
        options: JSON.stringify(p.options),
        note: p.note,
        enabled: p.enabled ? 1 : 0,
        sort: p.sort
      }
      if (p.id > 0) {
        db.prepare(
          `UPDATE price_products SET name=@name, category=@category, unit=@unit, mode=@mode, min_charge=@minCharge, min_area=@minArea,
           variants_json=@variants, options_json=@options, note=@note, enabled=@enabled, sort=@sort WHERE id=@id`
        ).run({ ...params, id: p.id })
        return toProduct(db.prepare('SELECT * FROM price_products WHERE id = ?').get(p.id) as Row)
      }
      const sort = (db.prepare('SELECT COALESCE(MAX(sort),0)+1 AS s FROM price_products').get() as Row).s
      const info = db
        .prepare(
          `INSERT INTO price_products (name, category, unit, mode, min_charge, min_area, variants_json, options_json, note, enabled, sort)
           VALUES (@name, @category, @unit, @mode, @minCharge, @minArea, @variants, @options, @note, @enabled, @sort)`
        )
        .run({ ...params, sort })
      return toProduct(db.prepare('SELECT * FROM price_products WHERE id = ?').get(info.lastInsertRowid) as Row)
    },
    remove(id: number): void {
      db.prepare('DELETE FROM price_products WHERE id = ?').run(id)
    },
    resetToDefault(): void {
      db.transaction(() => {
        db.prepare('DELETE FROM price_products').run()
        seedProducts(db)
      })()
    }
  }

  /* ---------------- 设置 ---------------- */
  const settings = {
    get(key: string, fallback = ''): string {
      const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as Row | undefined
      return r ? r.value : fallback
    },
    set(key: string, value: string): void {
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
    }
  }

  /* ---------------- 对账单数据 ---------------- */
  const statement = (customerId: number | null, month: string | null, onlyUnpaid: boolean): Order[] => {
    const conds = [`o.status != 'cancelled'`, '(@cid IS NULL OR o.customer_id = @cid)']
    if (month) conds.push(`strftime('%Y-%m', o.created_at) = @month`)
    if (onlyUnpaid) conds.push(`o.total > ${PAID_SQL}`)
    return loadOrders(conds.join(' AND '), { cid: customerId, month }).reverse()
  }

  return { customers, notes, followups, orders, prices, settings, statement }
}

export type Repo = ReturnType<typeof createRepo>
