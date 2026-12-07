import { clipboard } from 'electron'
import { createHash } from 'crypto'
import type { ClipboardContent } from '@shared/api'

const hash = (buf: Buffer | string): string => createHash('sha1').update(buf).digest('hex')

export class ClipboardWatcher {
  private timer: NodeJS.Timeout | null = null
  private lastHash = ''
  private selfHash = ''
  private enabled = false
  private onCapture: (content: ClipboardContent) => void

  constructor(onCapture: (content: ClipboardContent) => void) {
    this.onCapture = onCapture
  }

  /** 本软件主动写入剪贴板时调用，避免把自己复制的话术再抓回来 */
  markSelfWrite(text: string): void {
    this.selfHash = hash('t:' + text)
    this.lastHash = this.selfHash
  }

  isEnabled(): boolean {
    return this.enabled
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (!on) return
    // 开启时先记录当前剪贴板快照，不把旧内容当成新复制
    this.lastHash = this.snapshot().sig
    this.timer = setInterval(() => this.tick(), 800)
  }

  private snapshot(): { sig: string; content: ClipboardContent | null } {
    const img = clipboard.readImage()
    if (!img.isEmpty()) {
      const png = img.toPNG()
      const sig = hash(png)
      return {
        sig,
        content: { text: clipboard.readText(), html: '', imageDataUrl: 'data:image/png;base64,' + png.toString('base64') }
      }
    }
    const text = clipboard.readText()
    const html = clipboard.readHTML()
    if (!text.trim() && !html.trim()) return { sig: '', content: null }
    return { sig: hash('t:' + text), content: { text, html, imageDataUrl: null } }
  }

  private tick(): void {
    try {
      const { sig, content } = this.snapshot()
      if (!sig || !content) return
      if (sig === this.lastHash || sig === this.selfHash) return
      this.lastHash = sig
      this.onCapture(content)
    } catch {
      /* ignore transient clipboard lock */
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}
