// Windows 电脑版微信安全联动模块（仅使用系统标准 UI Automation 无障碍接口，不注入、不读内存、不自动发送消息）
import { execFile } from 'child_process'
import { clipboard } from 'electron'

export interface WeChatRect {
  x: number
  y: number
  width: number
  height: number
}

export interface WeChatSnapshot {
  supported: boolean
  connected: boolean
  processName: string
  chatTitle: string
  messages: string[]
  rect: WeChatRect | null
  error?: string
}

const READ_PS = String.raw`
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$code = @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Windows;
using System.Windows.Automation;

public static class WxReader {
  public static object Read() {
    var names = new[] { "WeChat", "Weixin" };
    Process target = null;
    foreach (var n in names) {
      var ps = Process.GetProcessesByName(n).Where(p => p.MainWindowHandle != IntPtr.Zero).ToArray();
      if (ps.Length > 0) { target = ps[0]; break; }
    }
    if (target == null) {
      return new { connected = false, processName = "", chatTitle = "", messages = new string[0], rect = (object)null, error = "未检测到运行中的电脑版微信窗口" };
    }
    var root = AutomationElement.FromHandle(target.MainWindowHandle);
    if (root == null) {
      return new { connected = false, processName = target.ProcessName, chatTitle = "", messages = new string[0], rect = (object)null, error = "无法读取微信窗口元素" };
    }
    Rect r = root.Current.BoundingRectangle;
    object rectObj = r.IsEmpty ? null : new { x = (int)r.X, y = (int)r.Y, width = (int)r.Width, height = (int)r.Height };

    // 1. 读取当前聊天标题：位于窗口右侧顶部的 Text/Edit 控件
    string chatTitle = "";
    try {
      double rightStart = r.X + r.Width * 0.25;
      double topLimit = r.Y + 110;
      var texts = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text));
      foreach (AutomationElement el in texts) {
        var name = (el.Current.Name ?? "").Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 60) continue;
        var br = el.Current.BoundingRectangle;
        if (br.IsEmpty) continue;
        if (br.X >= rightStart && br.Y >= r.Y && br.Y <= topLimit && br.Height >= 16) {
          chatTitle = name;
          break;
        }
      }
    } catch {}

    // 2. 读取消息列表（优先找名为“消息”/“Message”的 List，否则取右侧面积最大的 List）
    var messages = new List<string>();
    try {
      var lists = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.List));
      AutomationElement msgList = null;
      double bestArea = 0;
      double midX = r.X + r.Width * 0.3;
      foreach (AutomationElement l in lists) {
        var ln = (l.Current.Name ?? "").Trim();
        if (ln == "消息" || ln == "Message" || ln == "Messages") {
          msgList = l;
          break;
        }
        var br = l.Current.BoundingRectangle;
        if (!br.IsEmpty && br.X >= midX) {
          double area = br.Width * br.Height;
          if (area > bestArea) { bestArea = area; msgList = l; }
        }
      }
      if (msgList != null) {
        var items = msgList.FindAll(TreeScope.Children, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ListItem));
        int start = Math.Max(0, items.Count - 20);
        for (int i = start; i < items.Count; i++) {
          var txt = (items[i].Current.Name ?? "").Trim();
          if (!string.IsNullOrEmpty(txt) && txt != "[图片]" && txt.Length <= 500) {
            messages.Add(txt);
          }
        }
      }
    } catch {}

    return new {
      connected = true,
      processName = target.ProcessName,
      chatTitle = chatTitle,
      messages = messages.ToArray(),
      rect = rectObj,
      error = ""
    };
  }
}
"@

Add-Type -TypeDefinition $code -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase
$res = [WxReader]::Read()
$res | ConvertTo-Json -Depth 4 -Compress
`

const FILL_PS = String.raw`
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms

$code = @"
using System;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Forms;

public static class WxFill {
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

  public static string PasteToInput() {
    var names = new[] { "WeChat", "Weixin" };
    Process target = null;
    foreach (var n in names) {
      var ps = Process.GetProcessesByName(n).Where(p => p.MainWindowHandle != IntPtr.Zero).ToArray();
      if (ps.Length > 0) { target = ps[0]; break; }
    }
    if (target == null) return "NO_WECHAT";
    ShowWindow(target.MainWindowHandle, 9);
    SetForegroundWindow(target.MainWindowHandle);
    Thread.Sleep(120);

    try {
      var root = AutomationElement.FromHandle(target.MainWindowHandle);
      Rect r = root.Current.BoundingRectangle;
      var edits = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));
      AutomationElement best = null;
      double bestY = -1;
      double midX = r.X + r.Width * 0.25;
      foreach (AutomationElement e in edits) {
        var br = e.Current.BoundingRectangle;
        if (!br.IsEmpty && br.X >= midX && br.Y > bestY) {
          bestY = br.Y;
          best = e;
        }
      }
      if (best != null) {
        best.SetFocus();
        Thread.Sleep(80);
      }
    } catch {}

    SendKeys.SendWait("^v");
    return "OK";
  }
}
"@

Add-Type -TypeDefinition $code -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase, System.Windows.Forms
[WxFill]::PasteToInput()
`

function runPs(script: string, timeoutMs = 6000): Promise<string> {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(stderr?.trim() || err.message))
        else resolve(stdout.trim())
      }
    )
  })
}

export async function readWeChat(): Promise<WeChatSnapshot> {
  if (process.platform !== 'win32') {
    return {
      supported: false,
      connected: false,
      processName: '',
      chatTitle: '',
      messages: [],
      rect: null,
      error: '微信自动读取仅在 Windows 电脑版生效（当前为 macOS 预览环境）'
    }
  }
  try {
    const out = await runPs(READ_PS, 7000)
    const parsed = JSON.parse(out) as Omit<WeChatSnapshot, 'supported'>
    return { supported: true, ...parsed }
  } catch (e) {
    return {
      supported: true,
      connected: false,
      processName: '',
      chatTitle: '',
      messages: [],
      rect: null,
      error: `读取微信失败：${(e as Error).message}`
    }
  }
}

/** 将话术粘贴进微信输入框（绝不自动发送，由人核对后按回车） */
export async function fillWeChatInput(text: string): Promise<{ ok: boolean; pasted: boolean; message: string }> {
  clipboard.writeText(text)
  if (process.platform !== 'win32') {
    return { ok: true, pasted: false, message: '已复制到剪贴板（Windows 端可直接自动填入微信输入框）' }
  }
  try {
    const res = await runPs(FILL_PS, 5000)
    if (res.includes('OK')) {
      return { ok: true, pasted: true, message: '已填入微信输入框，请核对后按回车发送' }
    }
    return { ok: true, pasted: false, message: '未检测到微信窗口，已复制到剪贴板' }
  } catch {
    return { ok: true, pasted: false, message: '自动填入失败，已为您复制到剪贴板，请直接 Ctrl+V' }
  }
}
