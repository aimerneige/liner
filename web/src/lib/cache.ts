import type { Album } from '../api/client'

/** Album summaries seen in lists, so detail pages can render instantly. */
export const albumCache = new Map<string, Album>()

/** Spine colours extracted from covers, persisted across sessions. */
const SPINE_KEY = 'liner.spines'
let spines: Record<string, [string, string]> = {}
try {
  spines = JSON.parse(localStorage.getItem(SPINE_KEY) ?? '{}')
} catch {
  spines = {}
}
let saveTimer = 0
export function getSpineColor(id: string) {
  return spines[id]
}
export function setSpineColor(id: string, c: [string, string]) {
  spines[id] = c
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => localStorage.setItem(SPINE_KEY, JSON.stringify(spines)), 500)
}
