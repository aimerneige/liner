import { useEffect, useMemo, useState } from 'react'
import type { Album, AlbumDetail } from '../api/client'
import { hasCaseColor, sampleCaseColor } from '../lib/caseColor'
import { usePrintStyle } from '../lib/printStyle'
import { caseArt, type CaseArt } from '../packaging/caseArt'
import { loadCoverScreen, type CoverScreen } from '../packaging/coverScreen'
import { packAlbum } from '../packaging/liner'
import { needsCover } from '../packaging/styles'

/** The cover sampled for the styles printed from it: undefined until it is read, null when there is none. */
function useCoverScreen(url: string | undefined): CoverScreen | null | undefined {
  const [read, setRead] = useState<{ url: string; screen: CoverScreen | null }>()
  useEffect(() => {
    if (!url) return
    let live = true
    void loadCoverScreen(url).then((screen) => live && setRead({ url, screen }))
    return () => {
      live = false
    }
  }, [url])
  if (url === undefined) return undefined
  if (!url) return null
  return read?.url === url ? read.screen : undefined
}

/** Every printed part of an album's case, in its own print style or the one set for this browser. */
export function useCaseArt(album: Album | AlbumDetail, discIndex?: number): CaseArt
export function useCaseArt(album: Album | AlbumDetail | undefined, discIndex?: number): CaseArt | undefined
export function useCaseArt(album: Album | AlbumDetail | undefined, discIndex = 0): CaseArt | undefined {
  const fallback = usePrintStyle((s) => s.style)
  // a case opened before its spine was ever on screen has no colour from its cover yet
  const [sampled, setSampled] = useState('')
  useEffect(() => {
    if (!album || hasCaseColor(album)) return
    let live = true
    void sampleCaseColor(album).then((colors) => live && colors && setSampled(album.id + colors.color))
    return () => {
      live = false
    }
  }, [album])
  const pack = useMemo(() => {
    if (!album) return undefined
    const p = packAlbum(album)
    return { ...p, artworkStyle: p.artworkStyle ?? fallback }
  }, [album, fallback, sampled]) // eslint-disable-line react-hooks/exhaustive-deps
  const screen = useCoverScreen(needsCover(pack?.artworkStyle) && pack ? pack.frontCoverUrl || pack.coverUrl : undefined)
  return useMemo(() => pack && caseArt(pack, discIndex, screen), [pack, discIndex, screen])
}
