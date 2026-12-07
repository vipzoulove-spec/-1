import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('bridge', {
  invoke: (method: string, ...args: unknown[]) => ipcRenderer.invoke('api', method, args),
  on: (channel: string, cb: (...args: unknown[]) => void) => {
    const handler = (_e: unknown, ...args: unknown[]): void => cb(...args)
    ipcRenderer.on(channel, handler)
    return () => ipcRenderer.removeListener(channel, handler)
  }
})
