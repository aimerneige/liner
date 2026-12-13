import { create } from 'zustand'
import { api, type Me } from '../api/client'

interface Toast {
  id: number
  text: string
  kind: 'info' | 'error' | 'success'
}

interface UIState {
  me: Me | null | undefined // undefined = checking
  toasts: Toast[]
  setMe: (m: Me | null) => void
  checkSession: () => Promise<void>
  /** reload the account (role, picture) without ending the session on failure */
  refreshMe: () => Promise<void>
  logout: () => Promise<void>
  toast: (text: string, kind?: Toast['kind']) => void
  dismiss: (id: number) => void
}

let tid = 0

export const useUI = create<UIState>((set, get) => ({
  me: undefined,
  toasts: [],
  setMe: (me) => set({ me }),
  async checkSession() {
    try {
      set({ me: await api.me() })
    } catch {
      set({ me: null })
    }
  },
  async refreshMe() {
    const me = await api.me().catch(() => null)
    if (me && get().me) set({ me })
  },
  async logout() {
    await api.logout().catch(() => {})
    set({ me: null })
  },
  toast(text, kind = 'info') {
    const id = ++tid
    set({ toasts: [...get().toasts, { id, text, kind }] })
    setTimeout(() => get().dismiss(id), kind === 'error' ? 5200 : 3200)
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}))

export const toast = (text: string, kind?: Toast['kind']) => useUI.getState().toast(text, kind)
