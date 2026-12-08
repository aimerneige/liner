import react from '@vitejs/plugin-react'
import prefixer from 'postcss-prefix-selector'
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
    return prefixed
  },
})

// cd-cabinet's stylesheets (src/cabinet) are likewise copied from the
// original site; scope them under .cdc, the cabinet page's root.
const scopeCabinet = prefixer({
  prefix: '.cdc',
  includeFiles: [/[\\/]src[\\/]cabinet[\\/].*\.css$/, /react-easy-crop\.css$/],
  transform(prefix, selector, prefixed) {
    if (/^(:root|html|body|#root)$/.test(selector)) return prefix
    return prefixed
  },
})

// The Go server (default :8080) serves /api; in development Vite proxies to it.
const API = process.env.LINER_API ?? 'http://127.0.0.1:8080'

export default defineConfig({
  plugins: [react()],
  define: {
    __BUILD_YEAR__: JSON.stringify(new Date().getFullYear().toString()),
  },
  css: { postcss: { plugins: [scopeLumina, scopeCabinet] } },
  server: {
    proxy: { '/api': { target: API, changeOrigin: false } },
  },
  preview: {
    proxy: { '/api': { target: API, changeOrigin: false } },
  },
  test: {
    environment: 'jsdom',
  },
})
