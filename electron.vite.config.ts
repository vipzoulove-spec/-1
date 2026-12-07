import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const shared = resolve(__dirname, 'shared')

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['exceljs', 'zod'] })],
    resolve: { alias: { '@shared': shared } },
    build: { rollupOptions: { input: { index: resolve(__dirname, 'electron/main.ts') } } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': shared } },
    build: { rollupOptions: { input: { index: resolve(__dirname, 'electron/preload.ts') } } }
  },
  renderer: {
    root: resolve(__dirname, 'src'),
    resolve: { alias: { '@shared': shared, '@': resolve(__dirname, 'src') } },
    plugins: [react()],
    build: { rollupOptions: { input: resolve(__dirname, 'src/index.html') } }
  }
})
