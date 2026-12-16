import { useCallback, useEffect, useRef } from 'react'
import { openLook, recordLook, type LookFrom } from '../lib/history'

interface CaseState {
  open: boolean
  obiOff: boolean
  slipcaseOff: boolean
}

interface LookAlbum {
  id: string
  name: string
  artist: string
}

/**
 * Records what is done with a case for the listening history: opening it, the
 * obi slid off, the slipcase taken away. A case taken out of the cabinet opens
 * on its own the first time (entranceOpens), which is not counted.
 */
export function useCaseLooks(album: LookAlbum, from: LookFrom | undefined, state: CaseState, entranceOpens = false) {
  const prev = useRef<CaseState | null>(null)
  const entered = useRef(!entranceOpens)
  const albumRef = useRef(album)
  albumRef.current = album
  useEffect(() => {
    const was = prev.current
    prev.current = state
    if (!from) return
    const a = albumRef.current
    if (state.open && !(was?.open ?? false)) {
      if (entered.current) recordLook(a, 'open', from)
      entered.current = true
    }
    if (was && state.obiOff && !was.obiOff) recordLook(a, 'obi', from)
    if (was && state.slipcaseOff && !was.slipcaseOff) recordLook(a, 'slipcase', from)
  }, [from, state.open, state.obiOff, state.slipcaseOff]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** a look that lasts while the component is mounted: the booklet, the 360° view */
export function useLastingLook(album: LookAlbum | undefined, kind: 'booklet' | 'inspect', from: LookFrom | undefined) {
  const look = useRef<ReturnType<typeof openLook> | null>(null)
  const id = album?.id
  useEffect(() => {
    if (!from || !album?.id) return
    const l = openLook({ id: album.id, name: album.name, artist: album.artist }, kind, from)
    look.current = l
    return () => {
      l.close()
      look.current = null
    }
  }, [id, kind, from]) // eslint-disable-line react-hooks/exhaustive-deps
  return useCallback(() => look.current?.turned(), [])
}
