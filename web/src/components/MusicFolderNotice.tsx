import { FolderOpen, FolderX, RotateCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client'
import { useT } from '../i18n'
import { chooseMusicFolder, desktopBridge } from '../lib/desktop'
import { leaveGuarded } from '../lib/leaveGuard'
import { engine } from '../audio/engine'
import { toast } from '../store/ui'

const POLL = 4000

/**
 * The desktop client's music folder can go away, with the drive it is on. The
 * albums are still listed then, but none of them plays.
 */
export function MusicFolderNotice() {
  const t = useT()
  const [gone, setGone] = useState<string>()

  const look = useCallback(async () => {
    const f = await api.musicFolder().catch(() => undefined)
    if (f) setGone(f.missing ? f.folder : undefined)
    return f && !f.missing
  }, [])
  useEffect(() => {
    void look()
    window.addEventListener('focus', look)
    engine.audio.addEventListener('error', look)
    return () => {
      window.removeEventListener('focus', look)
      engine.audio.removeEventListener('error', look)
    }
  }, [look])

  // Once it is back, everything starts over: what was started without the
  // folder does not find it by itself. Unsaved work has time until "retry".
  useEffect(() => {
    if (!gone) return
    const timer = setInterval(async () => {
      if (!leaveGuarded() && !(await api.musicFolder().catch(() => undefined))?.missing) desktopBridge()?.restart()
    }, POLL)
    return () => clearInterval(timer)
  }, [gone])
  const retry = async () => {
    if (await look()) desktopBridge()?.restart()
    else toast(t('desktop.folder.stillGone'), 'error')
  }

  if (!gone) return null
  return (
    <div className="folder-gone" role="alert">
      <FolderX size={20} />
      <div>
        <strong>{t('desktop.folder.gone', { folder: gone })}</strong>
        <span>{t('desktop.folder.goneHint')}</span>
      </div>
      <button className="btn sm" onClick={() => void retry()}>
        <RotateCw size={15} /> {t('desktop.start.retry')}
      </button>
      <button className="btn sm" onClick={() => void chooseMusicFolder()}>
        <FolderOpen size={15} /> {t('desktop.folder.change')}
      </button>
    </div>
  )
}
