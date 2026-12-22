import { useCallback, useEffect, useState } from 'react'
import { tagsApi, type TagFolder } from '../../api/client'
import { useDrafts } from './drafts'

/** folders read before, shown at once while they are read again */
const cache = new Map<string, TagFolder>()

export function useFolder(path: string) {
  const [, redraw] = useState(0)
  const [tick, setTick] = useState(0)
  const [failed, setFailed] = useState<{ path: string; message: string }>()
  useEffect(() => {
    const ac = new AbortController()
    tagsApi.dir(path, ac.signal).then(
      (r) => {
        cache.set(path, r)
        useDrafts.getState().read(r.files)
        setFailed(undefined)
        redraw((n) => n + 1)
      },
      (e) => !ac.signal.aborted && setFailed({ path, message: (e as Error).message }),
    )
    return () => ac.abort()
  }, [path, tick])
  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { folder: cache.get(path), error: failed?.path === path ? failed.message : '', reload }
}

/** Only the sub-folders, for the folder list. */
export async function subfolders(path: string) {
  const known = cache.get(path)
  if (known) return known.dirs
  const r = await tagsApi.dir(path)
  cache.set(path, r)
  useDrafts.getState().read(r.files)
  return r.dirs
}
