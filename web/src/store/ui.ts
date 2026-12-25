import { create } from 'zustand'
import { api, ApiError, type Me } from '../api/client'

interface ToastAction {
  label: string
  run: () => void
}

interface Toast {
  id: number
  text: string
  kind: 'info' | 'error' | 'success'
  action?: ToastAction
}

interface UIState {
  me: Me | null | undefined // undefined = checking
  /** while checking: the server did not answer, which says nothing about the session */
  unreachable: boolean
  toasts: Toast[]
  setMe: (m: Me | null) => void
  checkSession: () => Promise<void>
  /** reload the account (role, picture) without ending the session on failure */
  refreshMe: () => Promise<void>
  logout: () => Promise<void>
  /** returns the id, for dismiss() */
  toast: (text: string, kind?: Toast['kind'], action?: ToastAction) => number
  dismiss: (id: number) => void
}

let tid = 0

export const useUI = create<UIState>((set, get) => ({
  me: undefined,
  unreachable: false,
  toasts: [],
  setMe: (me) => set({ me }),
  async checkSession() {
    try {
      set({ me: await api.me(), unreachable: false })
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) set({ me: null, unreachable: false })
      else set({ unreachable: true })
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
  toast(text, kind = 'info', action) {
    const id = ++tid
    set({ toasts: [...get().toasts, { id, text, kind, action }] })
    setTimeout(() => get().dismiss(id), action ? 8000 : kind === 'error' ? 5200 : 3200)
    return id
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}))

export const toast = (text: string, kind?: Toast['kind'], action?: ToastAction) => useUI.getState().toast(text, kind, action)
