import { create } from 'zustand'
import { api, ApiError, type Me } from '../api/client'
import { confirmDialog } from '../components/ConfirmDialog'
import { t } from '../i18n'
import { loadDownloads, offlineMe, rememberMe, removeDownload, useDownloads } from '../lib/downloads'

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
  /** the server did not answer, which says nothing about the session */
  unreachable: boolean
  /** the server does not answer, and what was downloaded is used instead */
  offline: boolean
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

/** a connection that is only half there may never answer */
const PATIENCE = 8000
const inTime = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, fail) => setTimeout(() => fail(new Error('timeout')), PATIENCE))])

export const useUI = create<UIState>((set, get) => ({
  me: undefined,
  unreachable: false,
  offline: false,
  toasts: [],
  setMe: (me) => set({ me }),
  async checkSession() {
    try {
      set({ me: await inTime(api.me()), unreachable: false, offline: false })
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) {
        // a proxy that is in the way does not end a session, with what may be unsaved in it
        if (get().me && !get().offline && e.status !== 401) return set({ unreachable: false })
        return set({ me: null, unreachable: false, offline: false })
      }
      const me = get().me ? undefined : await offlineMe()
      set(me ? { me, unreachable: true, offline: true } : { unreachable: true })
    }
  },
  async refreshMe() {
    const me = await api.me().catch(() => null)
    if (me && get().me) set({ me })
  },
  async logout() {
    const { albums, queue } = useDownloads.getState()
    if (albums.length || queue.length) {
      if (!(await confirmDialog(t('library.downloads.logout'), { confirmLabel: t('common.nav.logout'), danger: true }))) return
      await removeDownload().catch((e) => console.warn('[downloads]', e))
    }
    await api.logout().catch(() => {})
    rememberMe(null)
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

useUI.subscribe((s, prev) => {
  if (!s.me || s.offline || s.me === prev.me) return
  rememberMe(s.me)
  void loadDownloads(s.me.username)
})

export const toast = (text: string, kind?: Toast['kind'], action?: ToastAction) => useUI.getState().toast(text, kind, action)
