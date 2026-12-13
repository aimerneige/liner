import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, ApiError, type Album, type Asset } from '../api/client'
import { useT } from '../i18n'
import { toast } from '../store/ui'

/** Goes through the whole library and gets a cover for every album that has none. */
export function FetchCoversButton({ onFetched }: { onFetched: (albumId: string, cover: Asset) => void }) {
  const t = useT()
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const stop = useRef(false)
  useEffect(() => {
    stop.current = false
    return () => void (stop.current = true)
  }, [])

  const start = async () => {
    stop.current = false
    setProgress({ done: 0, total: 0 })
    let found = 0
    let missed = 0
    let failed = false
    try {
      const queue: Album[] = []
      for (let more = true, offset = 0; more && !stop.current; offset += 500) {
        const r = await api.albums('alphabeticalByName', 500, offset)
        queue.push(...r.albums)
        more = r.hasMore
      }
      const total = queue.length
      let done = 0
      const worker = async () => {
        for (let a = queue.shift(); a && !stop.current; a = queue.shift()) {
          try {
            // the server skips albums that have a cover
            const cover = await api.fetchMissingCover(a.id)
            if (cover) {
              found++
              onFetched(a.id, cover)
            }
          } catch (e) {
            if (!(e instanceof ApiError && e.status === 404)) throw e
            missed++
          }
          setProgress({ done: ++done, total })
        }
      }
      await Promise.all([worker(), worker(), worker()])
    } catch (e) {
      // a catalogue is down or the lookup turned off: stop instead of failing every album
      failed = true
      stop.current = true
      toast((e as Error).message, 'error')
    }
    setProgress(null)
    if (failed && !found) return
    if (missed) toast(t('library.covers.resultWithMissed', { found, missed }), found ? 'success' : 'info')
    else if (found) toast(t('library.covers.result', { found }), 'success')
    else if (!stop.current) toast(t('library.covers.allHaveCovers'), 'info')
  }

  return (
    <button className="btn ghost sm" onClick={() => (progress ? (stop.current = true) : void start())} title={t('library.covers.fetchAllTitle')}>
      {progress ? (
        <>
          <span className="spinner" /> {t('library.covers.checkingStop', progress)}
        </>
      ) : (
        <>
          <Sparkles size={15} /> {t('library.covers.fetchAll')}
        </>
      )}
    </button>
  )
}
