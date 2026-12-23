import { create } from 'zustand'
import { useI18nStore, t } from '../i18n'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { client, type ClientSettings, type Download } from './desktop'
import { watchOutputs } from './audioOutput'
import { startLyricsFeed } from './lyricsFeed'

interface ClientState {
  settings?: ClientSettings
  /** files being saved */
  downloads: Download[]
}

/** The desktop client as this page knows it; empty in a browser. */
export const useClient = create<ClientState>(() => ({ downloads: [] }))

export async function changeClient(patch: Parameters<NonNullable<typeof client>['change']>[0]) {
  const settings = await client?.change(patch)
  if (settings) useClient.setState({ settings })
}

function onDownload(d: Download) {
  const others = useClient.getState().downloads.filter((x) => x.id !== d.id)
  useClient.setState({ downloads: d.state === 'running' ? [...others, d].sort((a, b) => a.id - b.id) : others })
  if (d.state === 'done') toast(t('desktop.download.done', { name: d.name }), 'success', { label: t('desktop.folder.show'), run: () => client?.showDownload(d.id) })
  if (d.state === 'failed' && !cancelled.delete(d.id)) toast(t('desktop.download.failed', { name: d.name }), 'error')
}

const cancelled = new Set<number>()
export function cancelDownload(id: number) {
  cancelled.add(id)
  client?.cancelDownload(id)
}

let started = false

/** Connects the page with the window it is in: the client's menus say what plays, and its commands arrive here. */
export function startClientLink(openSettings: () => void) {
  if (!client || started) return
  started = true
  void client.settings().then((settings) => useClient.setState({ settings }))
  client.on('settings', (settings) => useClient.setState({ settings }))
  client.on('download', onDownload)
  client.on('update', (u) =>
    toast(t('desktop.update.available', { version: u.version }), 'info', { label: t('desktop.update.get'), run: () => client?.openUpdate() }),
  )
  client.on('command', (c) => {
    const P = usePlayer.getState()
    if (c === 'toggle') P.toggle()
    else if (c === 'next') P.next()
    else if (c === 'previous') P.prev()
    else openSettings()
  })

  const sayLocale = () => client?.locale(useI18nStore.getState().locale)
  sayLocale()
  useI18nStore.subscribe(sayLocale)

  let last = ''
  const sayPlayer = () => {
    const P = usePlayer.getState()
    const s = P.current()
    const state = s ? { title: s.title, artist: s.artist, playing: P.playing } : null
    const now = JSON.stringify(state)
    if (now !== last) client?.player(state)
    last = now
  }
  sayPlayer()
  usePlayer.subscribe(sayPlayer)
  startLyricsFeed()
  watchOutputs()
}
