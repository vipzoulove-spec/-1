import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  safeStorage,
  screen,
  shell,
  Tray
} from 'electron'
import { join, basename, extname } from 'path'
import { readFileSync } from 'fs'
import ExcelJS from 'exceljs'
import { openDb, type DB } from './db'
import { createRepo, type Repo } from './repo'
import { DEFAULT_REPLY_STYLE, extractSpecs, generateReplies, parsePriceTable, testConnection, type AiConfig } from './ai'
import { exportStatement } from './export'
import { ClipboardWatcher } from './clipboardWatcher'
import { fillWeChatInput, readWeChat } from './wechat'
import type { Api, ApiMethod, DesktopState } from '@shared/api'
import type { AiSettings } from '@shared/types'

let win: BrowserWindow | null = null
let tray: Tray | null = null
let db: DB
let repo: Repo
let watcher: ClipboardWatcher
let wechatTimer: NodeJS.Timeout | null = null
let lastWeChatTitle = ''
let isQuitting = false

// 单实例锁：重复双击图标时唤醒已有窗口
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

/* ---------- API Key 加密存储 ---------- */
function saveKey(key: string): void {
  if (!key) return repo.settings.set('ai.key', '')
  if (safeStorage.isEncryptionAvailable()) {
    repo.settings.set('ai.key', 'enc:' + safeStorage.encryptString(key).toString('base64'))
  } else {
    repo.settings.set('ai.key', 'plain:' + key)
  }
}
function loadKey(): string {
  const raw = repo.settings.get('ai.key')
  if (raw.startsWith('enc:')) {
    try {
      return safeStorage.decryptString(Buffer.from(raw.slice(4), 'base64'))
    } catch {
      return ''
    }
  }
  if (raw.startsWith('plain:')) return raw.slice(6)
  return ''
}
function aiConfig(): AiConfig {
  return {
    baseUrl: repo.settings.get('ai.baseUrl', 'https://api.deepseek.com/v1'),
    apiKey: loadKey(),
    model: repo.settings.get('ai.model', 'deepseek-chat'),
    visionModel: repo.settings.get('ai.visionModel', ''),
    replyStyle: repo.settings.get('ai.replyStyle', DEFAULT_REPLY_STYLE)
  }
}
function aiSettings(): AiSettings {
  const c = aiConfig()
  return { baseUrl: c.baseUrl, model: c.model, visionModel: c.visionModel, replyStyle: c.replyStyle, hasKey: !!c.apiKey }
}

const stamp = (): string => {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

/* ---------- 窗口与桌面状态 ---------- */
function getDesktopState(): DesktopState {
  return {
    alwaysOnTop: win?.isAlwaysOnTop() ?? repo.settings.get('win.alwaysOnTop', '0') === '1',
    clipboardWatch: watcher?.isEnabled() ?? false,
    wechatAutoWatch: repo.settings.get('wechat.autoWatch', '0') === '1',
    platform: process.platform
  }
}

function broadcastDesktopState(): void {
  const s = getDesktopState()
  win?.webContents.send('desktop:state', s)
  refreshTrayMenu()
}

function setAlwaysOnTop(on: boolean): DesktopState {
  repo.settings.set('win.alwaysOnTop', on ? '1' : '0')
  win?.setAlwaysOnTop(on, 'floating')
  broadcastDesktopState()
  return getDesktopState()
}

async function snapRight(): Promise<{ snappedTo: 'wechat' | 'screen' }> {
  if (!win) return { snappedTo: 'screen' }
  const bounds = win.getBounds()
  const display = screen.getDisplayNearestPoint({ x: bounds.x + Math.round(bounds.width / 2), y: bounds.y + 40 })
  const wa = display.workArea

  // Windows 下优先贴靠微信窗口右侧
  if (process.platform === 'win32') {
    const wx = await readWeChat()
    if (wx.connected && wx.rect && wx.rect.width > 200) {
      const targetH = Math.min(Math.max(wx.rect.height, 560), wa.height)
      let targetX = wx.rect.x + wx.rect.width + 4
      if (targetX + bounds.width > wa.x + wa.width) {
        targetX = wa.x + wa.width - bounds.width
      }
      const targetY = Math.max(wa.y, Math.min(wx.rect.y, wa.y + wa.height - targetH))
      win.setBounds({ x: targetX, y: targetY, width: bounds.width, height: targetH }, true)
      return { snappedTo: 'wechat' }
    }
  }

  // 贴靠当前屏幕工作区右侧
  const h = Math.min(bounds.height, wa.height - 24)
  const x = wa.x + wa.width - bounds.width - 8
  const y = wa.y + Math.round((wa.height - h) / 2)
  win.setBounds({ x, y, width: bounds.width, height: h }, true)
  return { snappedTo: 'screen' }
}

function showWindow(): void {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

/* ---------- 微信自动监听（Windows 下定时检测当前聊天标题） ---------- */
function setWeChatAutoWatch(on: boolean): DesktopState {
  repo.settings.set('wechat.autoWatch', on ? '1' : '0')
  if (wechatTimer) {
    clearInterval(wechatTimer)
    wechatTimer = null
  }
  if (on && process.platform === 'win32') {
    wechatTimer = setInterval(async () => {
      if (!win || win.isDestroyed()) return
      const snap = await readWeChat()
      if (snap.connected && snap.chatTitle && snap.chatTitle !== lastWeChatTitle) {
        lastWeChatTitle = snap.chatTitle
        win.webContents.send('wechat:chat-changed', { chatTitle: snap.chatTitle, messages: snap.messages })
      }
    }, 2500)
  }
  broadcastDesktopState()
  return getDesktopState()
}

/* ---------- 系统托盘 ---------- */
function createTrayIcon(): Electron.NativeImage {
  // 16×16 翡翠绿圆角图标（无需外部图片文件）
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect x="2" y="2" width="28" height="28" rx="8" fill="#07C160"/>
    <path d="M16 8l2.2 5.8L24 16l-5.8 2.2L16 24l-2.2-5.8L8 16l5.8-2.2z" fill="#fff"/>
  </svg>`
  const img = nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'))
  return img.resize({ width: 18, height: 18 })
}

function refreshTrayMenu(): void {
  if (!tray) return
  const s = getDesktopState()
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示 / 隐藏窗口 (Ctrl+Shift+Q)', click: () => (win?.isVisible() ? win.hide() : showWindow()) },
      { type: 'separator' },
      { label: '窗口置顶', type: 'checkbox', checked: s.alwaysOnTop, click: () => setAlwaysOnTop(!s.alwaysOnTop) },
      {
        label: '剪贴板自动监听',
        type: 'checkbox',
        checked: s.clipboardWatch,
        click: () => {
          watcher.setEnabled(!s.clipboardWatch)
          repo.settings.set('clipboard.watch', !s.clipboardWatch ? '1' : '0')
          broadcastDesktopState()
        }
      },
      { label: '贴靠屏幕右侧', click: () => void snapRight() },
      { type: 'separator' },
      {
        label: '退出快印算价助手',
        click: () => {
          isQuitting = true
          app.quit()
        }
      }
    ])
  )
}

function setupTray(): void {
  try {
    tray = new Tray(createTrayIcon())
    tray.setToolTip('快印算价助手')
    tray.on('click', () => (win?.isVisible() ? win.focus() : showWindow()))
    tray.on('double-click', showWindow)
    refreshTrayMenu()
  } catch {
    /* ignore tray errors on headless env */
  }
}

/* ---------- IPC 处理 ---------- */
type Handlers = { [K in ApiMethod]: (...args: Parameters<Api[K]>) => ReturnType<Api[K]> }

function buildHandlers(): Handlers {
  const { customers, notes, followups, orders, prices } = repo
  return {
    customerList: (q) => customers.list(q),
    customerGet: (id) => customers.get(id),
    customerCreate: (c) => customers.create(c),
    customerUpdate: (id, c) => customers.update(id, c),
    customerRemove: (id) => customers.remove(id),
    customerStats: (id) => customers.stats(id),

    noteList: (cid) => notes.list(cid),
    noteAdd: (cid, content) => notes.add(cid, content),
    noteUpdate: (id, content) => notes.update(id, content),
    noteRemove: (id) => notes.remove(id),

    followupList: (cid, all) => followups.list(cid, all),
    followupAdd: (cid, content, due) => followups.add(cid, content, due),
    followupToggle: (id, done) => followups.toggle(id, done),
    followupRemove: (id) => followups.remove(id),

    orderList: (cid, tab) => orders.list(cid, tab),
    orderCreate: (input) => orders.create(input),
    orderSetStatus: (id, s) => orders.setStatus(id, s),
    orderSetRemark: (id, r) => orders.setRemark(id, r),
    orderRemove: (id) => orders.remove(id),
    paymentAdd: (oid, amt, method, note) => orders.addPayment(oid, amt, method, note),
    paymentRemove: (pid) => orders.removePayment(pid),
    settleCustomer: (cid, amt, method, note) => orders.settleCustomer(cid, amt, method, note),

    priceList: () => prices.list(),
    priceSave: (p) => prices.save(p),
    priceRemove: (id) => prices.remove(id),
    priceReset: () => prices.resetToDefault(),
    pricePickFile: async () => {
      const r = await dialog.showOpenDialog(win!, {
        title: '选择价目表文件（图片 / Excel / CSV）',
        properties: ['openFile'],
        filters: [
          { name: '价目表文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'xlsx', 'csv', 'txt'] },
          { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
          { name: '表格 / 文本', extensions: ['xlsx', 'csv', 'txt'] }
        ]
      })
      if (r.canceled || !r.filePaths[0]) return null
      const file = r.filePaths[0]
      const ext = extname(file).toLowerCase()
      const fileName = basename(file)
      if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
        const b64 = readFileSync(file).toString('base64')
        return { fileName, text: '', imageDataUrl: `data:${mime};base64,${b64}` }
      }
      if (ext === '.xlsx') {
        const wb = new ExcelJS.Workbook()
        await wb.xlsx.readFile(file)
        const parts: string[] = []
        wb.eachSheet((ws) => {
          const rows: string[] = []
          ws.eachRow((row) => {
            const cells = (row.values as unknown[])
              .slice(1)
              .map((v) => (v && typeof v === 'object' && 'text' in v ? String((v as { text: unknown }).text) : String(v ?? '')).trim())
            if (cells.some(Boolean)) rows.push(cells.join(' | '))
          })
          if (rows.length) parts.push(`【工作表：${ws.name}】\n${rows.join('\n')}`)
        })
        return { fileName, text: parts.join('\n\n'), imageDataUrl: null }
      }
      return { fileName, text: readFileSync(file, 'utf8'), imageDataUrl: null }
    },
    priceAiParse: (input) => parsePriceTable(aiConfig(), input),
    priceBatchImport: (items, mode) => {
      const existing = prices.list()
      const byName = new Map(existing.map((p) => [p.name.trim(), p]))
      let added = 0
      let updated = 0
      for (const it of items) {
        const match = byName.get(it.name.trim())
        if (mode === 'replace' && match) {
          prices.save({ ...it, id: match.id, enabled: true, sort: match.sort })
          updated += 1
        } else {
          prices.save({ ...it, id: 0, enabled: true, sort: 0 })
          added += 1
        }
      }
      return { added, updated }
    },

    aiGetSettings: () => aiSettings(),
    aiSaveSettings: (s) => {
      repo.settings.set('ai.baseUrl', s.baseUrl.trim())
      repo.settings.set('ai.model', s.model.trim())
      repo.settings.set('ai.visionModel', s.visionModel.trim())
      repo.settings.set('ai.replyStyle', s.replyStyle.trim() || DEFAULT_REPLY_STYLE)
      if (s.apiKey !== undefined) saveKey(s.apiKey.trim())
      return aiSettings()
    },
    aiTest: () => testConnection(aiConfig()),
    aiExtract: (input) => extractSpecs(aiConfig(), prices.list(), input),
    aiReplies: (input) => generateReplies(aiConfig(), input),

    clipboardRead: () => {
      const img = clipboard.readImage()
      return {
        text: clipboard.readText(),
        html: clipboard.readHTML(),
        imageDataUrl: img.isEmpty() ? null : img.toDataURL()
      }
    },
    clipboardWrite: (text) => {
      watcher.markSelfWrite(text)
      clipboard.writeText(text)
    },
    clipboardSetWatch: (on) => {
      watcher.setEnabled(on)
      repo.settings.set('clipboard.watch', on ? '1' : '0')
      broadcastDesktopState()
      return getDesktopState()
    },

    windowGetState: () => getDesktopState(),
    windowSetAlwaysOnTop: (on) => setAlwaysOnTop(on),
    windowSnapRight: () => snapRight() as unknown as { snappedTo: 'wechat' | 'screen' },

    wechatSetAutoWatch: (on) => setWeChatAutoWatch(on),
    wechatReadChat: async () => {
      const snap = await readWeChat()
      return {
        supported: snap.supported,
        connected: snap.connected,
        processName: snap.processName,
        chatTitle: snap.chatTitle,
        messages: snap.messages,
        error: snap.error
      }
    },
    wechatFillInput: async (text) => {
      watcher.markSelfWrite(text)
      return await fillWeChatInput(text)
    },

    exportStatement: async (input) => {
      const customer = input.customerId ? customers.get(input.customerId) : null
      const name = customer ? customer.name : '全部客户'
      const title = `${name} 对账单${input.month ? `（${input.month}）` : ''}${input.onlyUnpaid ? ' - 未结清' : ''}`
      const list = repo.statement(input.customerId, input.month, input.onlyUnpaid)
      if (list.length === 0) throw new Error('没有符合条件的订单')
      const r = await dialog.showSaveDialog(win!, {
        title: '导出对账单',
        defaultPath: `${name}-对账单-${input.month ?? stamp()}.${input.format}`,
        filters: [input.format === 'xlsx' ? { name: 'Excel', extensions: ['xlsx'] } : { name: 'CSV', extensions: ['csv'] }]
      })
      if (r.canceled || !r.filePath) return null
      await exportStatement(r.filePath, input.format, title, list)
      shell.showItemInFolder(r.filePath)
      return r.filePath
    },
    backupDb: async () => {
      const r = await dialog.showSaveDialog(win!, {
        title: '备份数据库',
        defaultPath: `快印算价助手-备份-${stamp()}.db`,
        filters: [{ name: 'SQLite 数据库', extensions: ['db'] }]
      })
      if (r.canceled || !r.filePath) return null
      await db.backup(r.filePath)
      shell.showItemInFolder(r.filePath)
      return r.filePath
    },
    openDataFolder: () => {
      shell.openPath(app.getPath('userData'))
    },
    appInfo: () => ({ version: app.getVersion(), dataPath: join(app.getPath('userData'), 'data.db') })
  }
}

function createWindow(): void {
  let saved: { x?: number; y?: number; width?: number; height?: number } = {}
  try {
    const raw = repo.settings.get('win.bounds')
    if (raw) saved = JSON.parse(raw)
  } catch {
    /* ignore */
  }
  const alwaysOnTop = repo.settings.get('win.alwaysOnTop', '0') === '1'

  win = new BrowserWindow({
    x: saved.x,
    y: saved.y,
    width: saved.width || 380,
    height: saved.height || 800,
    minWidth: 340,
    minHeight: 520,
    title: '快印算价助手',
    backgroundColor: '#F5F7F9',
    autoHideMenuBar: true,
    alwaysOnTop,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  const saveBounds = (): void => {
    if (!win || win.isMinimized() || win.isMaximized()) return
    repo.settings.set('win.bounds', JSON.stringify(win.getBounds()))
  }
  win.on('moved', saveBounds)
  win.on('resized', saveBounds)

  // Windows 下关闭窗口时隐藏到系统托盘，避免误关丢失监听
  win.on('close', (e) => {
    if (!isQuitting && tray) {
      e.preventDefault()
      win?.hide()
    }
  })

  win.on('ready-to-show', () => {
    win?.show()
    broadcastDesktopState()
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.on('second-instance', () => showWindow())

app.whenReady().then(() => {
  db = openDb(join(app.getPath('userData'), 'data.db'))
  repo = createRepo(db)

  watcher = new ClipboardWatcher((content) => {
    if (!win || win.isDestroyed()) return
    win.webContents.send('clipboard:captured', content)
    if (!win.isVisible()) {
      if (Notification.isSupported()) {
        const n = new Notification({
          title: '快印算价助手 · 已捕获剪贴板',
          body: content.imageDataUrl ? '已捕获一张截图，点击识别算价' : content.text.slice(0, 60)
        })
        n.on('click', showWindow)
        n.show()
      }
    }
  })
  if (repo.settings.get('clipboard.watch', '0') === '1') watcher.setEnabled(true)

  const handlers = buildHandlers() as unknown as Record<string, (...a: unknown[]) => unknown>
  ipcMain.handle('api', async (_e, method: string, args: unknown[]) => {
    const fn = handlers[method]
    if (!fn) throw new Error(`未知方法：${method}`)
    return await fn(...args)
  })

  createWindow()
  setupTray()
  if (repo.settings.get('wechat.autoWatch', '0') === '1') setWeChatAutoWatch(true)

  globalShortcut.register('CommandOrControl+Shift+Q', () => {
    if (win?.isVisible() && win.isFocused()) win.hide()
    else showWindow()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
    else showWindow()
  })
})

app.on('before-quit', () => {
  isQuitting = true
  globalShortcut.unregisterAll()
  watcher?.stop()
  if (wechatTimer) clearInterval(wechatTimer)
  try {
    db?.close()
  } catch {
    /* ignore */
  }
})
