import { Image as ImageIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { originalOf, printedCover, sized, type Album, type AlbumDetail } from '../api/client'
import { t as translate, useT } from '../i18n'
import { useCaseOriginals } from '../lib/caseOriginals'
import type { CaseArt } from '../packaging/caseArt'
import { toast } from '../store/ui'
import { useCaseArt, useCloseUp } from './useCaseArt'

/** Applies f to the address of every picture from the server within art; generated ones are data. */
export function mapPictures<T>(art: T, f: (url: string) => string): T {
  if (typeof art === 'string') return (/^\/api\/(assets|cover)\//.test(art) ? f(art) : art) as T
  if (Array.isArray(art)) return art.map((v) => mapPictures(v, f)) as T
  if (art && typeof art === 'object') return Object.fromEntries(Object.entries(art).map(([k, v]) => [k, mapPictures(v, f)])) as T
  return art
}

/** Originals loaded at once: a browser has six connections to a server, and the music needs one. */
const AT_ONCE = 2

/** Loads pictures ahead of showing them, in order; says which are there, and which will not come. */
function useLoaded(urls: string[]) {
  const [loaded, setLoaded] = useState<Record<string, boolean>>({})
  /** keeps what is loaded from being thrown away while it is in use */
  const images = useRef(new Map<string, HTMLImageElement>())
  const key = urls.join('\n')
  useEffect(() => {
    const list = key ? key.split('\n') : []
    for (const url of images.current.keys()) if (!list.includes(url)) images.current.delete(url)
    setLoaded((was) => Object.fromEntries(Object.entries(was).filter(([url, ok]) => ok && images.current.has(url))))
    const queue = list.filter((url) => !images.current.has(url))
    const running = new Set<HTMLImageElement>()
    let live = true
    let failed = 0
    const next = () => {
      const url = queue.shift()
      if (!url) {
        if (!running.size && failed) toast(translate('packaging.caseActions.originalsFailed', { count: failed }), 'error')
        return
      }
      const img = new Image()
      running.add(img)
      img.src = url
      const done = (ok: boolean) => {
        running.delete(img)
        if (!live) return
        if (ok) images.current.set(url, img)
        else failed++
        setLoaded((was) => ({ ...was, [url]: ok }))
        next()
      }
      // decoded too, so that it takes the copy's place at once
      img.decode().then(() => done(true), () => done(false))
    }
    for (let i = 0; i < AT_ONCE; i++) next()
    return () => {
      live = false
      for (const img of running) img.src = ''
    }
  }, [key])
  return loaded
}

const NONE: string[] = []

/**
 * A case to look at in 3D: with compressed copies of its pictures, larger ones
 * from when it is zoomed in on, or, if that is switched on, the originals. Each
 * original takes the place of its copy once it has loaded.
 */
export function useShownCase(album: Album | AlbumDetail, discIndex: number, zoom: number) {
  const on = useCaseOriginals((s) => s.on)
  const closeUp = useCloseUp(zoom)
  const art = useCaseArt(album, discIndex, closeUp && !on)
  const cover = printedCover(album)
  const copies = useMemo<CaseArt>(
    () => (art.frontCover ? { ...art, frontCover: (closeUp && !on ? cover : sized(cover, 1000)) || art.frontCover } : art),
    [art, cover, closeUp, on],
  )
  const originals = useMemo(() => {
    if (!on) return NONE
    const urls = new Set<string>()
    mapPictures(copies, (url) => (urls.add(originalOf(url)), url))
    return [...urls]
  }, [copies, on])
  const loaded = useLoaded(originals)
  const shown = useMemo(
    () => (on ? mapPictures(copies, (url) => (loaded[originalOf(url)] ? originalOf(url) : url)) : copies),
    [copies, loaded, on],
  )
  return { art: shown, loading: originals.some((url) => loaded[url] === undefined) }
}

/** Switches the 3D cases of this browser between originals and compressed copies. */
export function OriginalsToggle({ className, loading }: { className: string; loading: boolean }) {
  const t = useT()
  const { on, toggle } = useCaseOriginals()
  return (
    <button
      type="button"
      className={'case-originals ' + className + (on ? ' on' : '')}
      aria-pressed={on}
      aria-busy={loading}
      title={t(loading ? 'packaging.caseActions.originalsLoading' : 'packaging.caseActions.originalsHint')}
      onClick={toggle}
    >
      {loading ? <span className="spinner" /> : <ImageIcon size={14} />} {t('packaging.caseActions.originals')}
    </button>
  )
}
