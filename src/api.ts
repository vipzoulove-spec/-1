import type { Api } from '@shared/api'

declare global {
  interface Window {
    bridge: {
      invoke: (method: string, ...args: unknown[]) => Promise<unknown>
      on: (channel: string, cb: (...args: unknown[]) => void) => () => void
    }
  }
}

type AsyncApi = { [K in keyof Api]: (...args: Parameters<Api[K]>) => Promise<Awaited<ReturnType<Api[K]>>> }

/** 类型安全的后端调用：api.customerList('张') */
export const api = new Proxy({} as AsyncApi, {
  get:
    (_t, method: string) =>
    async (...args: unknown[]) => {
      try {
        return await window.bridge.invoke(method, ...args)
      } catch (e) {
        // Electron 会把错误包装成 "Error invoking remote method 'api': Error: xxx"
        const msg = String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
        throw new Error(msg)
      }
    }
})

export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
