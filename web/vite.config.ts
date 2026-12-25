import react from '@vitejs/plugin-react'
import prefixer from 'postcss-prefix-selector'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// lumina's stylesheets (src/lumina) are copied unchanged from lumina-lyrics,
// whose page they owned. Scope them under .lumina so their class names and
// element rules cannot leak into the rest of Liner.
const scopeLumina = prefixer({
  prefix: '.lumina',
  includeFiles: [/[\\/]src[\\/]lumina[\\/].*\.css$/],
  transform(prefix, selector, prefixed) {
    if (/^(:root|html|body|#root)$/.test(selector)) return prefix
    if (selector === '.np') return prefix + selector
    // resets of bare elements must not outrank the classes (.btn, .input) of
    // Liner's own panels inside Now Playing
    if (/^(\*|button|input|textarea|select)$/.test(selector)) return `:where(${prefix}) ${selector}`
    return prefixed
  },
})

// Fontsource sheets list a WOFF fallback after each WOFF2 file; every browser
// Liner supports takes WOFF2, so the fallbacks stay out of the build.
const woff2Only: Plugin = {
  name: 'liner-woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!/[\\/]@fontsource[\\/].*\.css$/.test(id)) return
    return code.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, '')
  },
}

// The Go server (default :8080) serves /api; in development Vite proxies to it.
const API = process.env.LINER_API ?? 'http://127.0.0.1:8080'

export default defineConfig({
  plugins: [react(), woff2Only],
  css: { postcss: { plugins: [scopeLumina] } },
  // the desktop client's lyrics window is a page of its own
  build: { rollupOptions: { input: ['index.html', 'desktop-lyrics.html'] } },
  server: {
    proxy: { '/api': { target: API, changeOrigin: false, ws: true } },
  },
  preview: {
    proxy: { '/api': { target: API, changeOrigin: false, ws: true } },
  },
  test: {
    environment: 'jsdom',
  },
})
