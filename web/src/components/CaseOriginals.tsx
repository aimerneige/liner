import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { originalOf, printedCover, sized, type Album, type AlbumDetail } from '../api/client'
import { t as translate, useT } from '../i18n'
import { pictureBlobs, useCaseOriginals } from '../lib/caseOriginals'
import type { CaseArt } from '../packaging/caseArt'
import { toast } from '../store/ui'
import { useCaseArt } from './useCaseArt'
import './caseoriginals.css'

/** Applies f to the address of every picture from the server within art; generated ones are data. */
export function mapPictures<T>(art: T, f: (url: string) => string): T {
  if (typeof art === 'string') return (/^\/api\/(assets|cover)\//.test(art) ? f(art) : art) as T
  if (Array.isArray(art)) return art.map((v) => mapPictures(v, f)) as T
  if (art && typeof art === 'object') return Object.fromEntries(Object.entries(art).map(([k, v]) => [k, mapPictures(v, f)])) as T
  return art
}

export interface LoadProgress {
  done: number
  total: number
  /** how much of all pictures is there, 0 to 1 */
  share: number
  bytes: number
}

/** Downloads a picture, telling how many of its bytes are there. The total is 0 when the server does not say. */
async function download(url: string, signal: AbortSignal, tell: (bytes: number, total: number) => void): Promise<Blob> {
  const res = await fetch(url, { signal, credentials: 'same-origin' })
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`)
  const total = Number(res.headers.get('Content-Length')) || 0
  const parts: BlobPart[] = []
  const reader = res.body.getReader()
  for (let bytes = 0; ; ) {
    const { done, value } = await reader.read()
    if (done) return new Blob(parts, { type: res.headers.get('Content-Type') ?? '' })
    parts.push(value)
    bytes += value.length
    tell(bytes, total)
  }
}

function release(src: string) {
  URL.revokeObjectURL(src)
  pictureBlobs.delete(src)
}

/** Originals loaded at once: a browser has six connections to a server, and the music needs one. */
const AT_ONCE = 2

/**
 * Loads pictures ahead of showing them, in order. Gives the address each is
 * shown from once it is there, null for one that will not come, and how far the
 * rest is. `size` is how large a picture is compared with the others.
 */
function useLoaded(urls: string[], size: (url: string) => number) {
  const [loaded, setLoaded] = useState<Record<string, string | null>>({})
  const [progress, setProgress] = useState<LoadProgress>()
  /** what is loaded; the image keeps it decoded while it is in use */
  const kept = useRef(new Map<string, { src: string; img: HTMLImageElement }>())
  const sizeRef = useRef(size)
  sizeRef.current = size
  const key = urls.join('\n')
  useEffect(() => {
    // switched off: what is there is kept until the case is put away, to switch back at once
    if (!key) return setProgress(undefined)
    const list = key.split('\n')
    for (const [url, { src }] of kept.current) {
      if (list.includes(url)) continue
      release(src)
      kept.current.delete(url)
    }
    setLoaded(Object.fromEntries([...kept.current].map(([url, { src }]) => [url, src])))
    const queue = list.filter((url) => !kept.current.has(url))
    if (!queue.length) return setProgress(undefined)

    const abort = new AbortController()
    const weight = new Map(list.map((url) => [url, sizeRef.current(url)]))
    const all = [...weight.values()].reduce((a, b) => a + b, 0)
    /** how much of each picture is there */
    const there = new Map(list.map((url) => [url, kept.current.has(url) ? 1 : 0]))
    const bytes = new Map<string, number>()
    let [done, failed, told] = [list.length - queue.length, 0, 0]
    const tell = (now = performance.now()) => {
      told = now
      const share = list.reduce((sum, url) => sum + there.get(url)! * weight.get(url)!, 0) / all
      setProgress({ done, total: list.length, share, bytes: [...bytes.values()].reduce((a, b) => a + b, 0) })
    }
    const load = async () => {
      for (let url = queue.shift(); url && !abort.signal.aborted; url = queue.shift()) {
        const at = url
        let src: string | null = null
        try {
          const blob = await download(at, abort.signal, (got, total) => {
            bytes.set(at, got)
            // the rest is decoding it
            there.set(at, total ? 0.97 * Math.min(1, got / total) : 0)
            const now = performance.now()
            if (now - told > 100) tell(now)
          })
          src = URL.createObjectURL(blob)
          pictureBlobs.set(src, blob)
          const img = new Image()
          img.src = src
          // decoded before it is shown, so that it takes the copy's place at once
          await img.decode()
          if (!abort.signal.aborted) kept.current.set(at, { src, img })
        } catch {
          if (src) release(src)
          src = null
          failed++
        }
        if (abort.signal.aborted) {
          if (src) release(src)
          return
        }
        done++
        there.set(at, 1)
        setLoaded((was) => ({ ...was, [at]: src }))
        tell()
      }
    }
    tell()
    void Promise.all(Array.from({ length: AT_ONCE }, load)).then(() => {
      if (abort.signal.aborted) return
      setProgress(undefined)
      if (failed) toast(translate('packaging.caseActions.originalsFailed', { count: failed }), 'error')
    })
    return () => abort.abort()
  }, [key])
  useEffect(() => {
    const pictures = kept.current
    return () => {
      for (const { src } of pictures.values()) release(src)
      pictures.clear()
    }
  }, [])
  return { loaded, progress }
}

const NONE: string[] = []

/**
 * A case to look at in 3D: with compressed copies of its pictures or, if that is
 * switched on, the originals. Each takes the place of its copy once it has loaded.
 */
export function useShownCase(album: Album | AlbumDetail, discIndex: number) {
  const on = useCaseOriginals((s) => s.on)
  const art = useCaseArt(album, discIndex)
  const cover = printedCover(album)
  const copies = useMemo<CaseArt>(
    () => (art.frontCover ? { ...art, frontCover: sized(cover, 1000) || art.frontCover } : art),
    [art, cover],
  )
  const originals = useMemo(() => {
    if (!on) return NONE
    const urls = new Set<string>()
    mapPictures(copies, (url) => (urls.add(originalOf(url)), url))
    return [...urls]
  }, [copies, on])
  const pixels = useMemo(
    () => new Map('assets' in album ? album.assets.map((a) => [originalOf(a.url), a.width * a.height] as const) : []),
    [album],
  )
  const { loaded, progress } = useLoaded(originals, (url) => pixels.get(url) || 1_000_000)
  const shown = useMemo(() => (on ? mapPictures(copies, (url) => loaded[originalOf(url)] ?? url) : copies), [copies, loaded, on])
  return { art: shown, crisp: on, progress }
}

/** Switches the 3D cases of this browser between originals and compressed copies. */
export function OriginalsSwitch({ className }: { className: string }) {
  const t = useT()
  const { on, toggle } = useCaseOriginals()
  return (
    <button type="button" role="switch" aria-checked={on} className={'case-originals ' + className} title={t('packaging.caseActions.originalsHint')} onClick={toggle}>
      {t('packaging.caseActions.originals')}
      <span className={'case-switch' + (on ? ' on' : '')} aria-hidden="true" />
    </button>
  )
}

/** How far the originals are, above the toolbar it is in. Not shown when they are there at once. */
export function OriginalsProgress({ progress }: { progress?: LoadProgress }) {
  const t = useT()
  const label = t('packaging.caseActions.originalsLoading')
  const percent = Math.floor((progress?.share ?? 0) * 100)
  return (
    <AnimatePresence>
      {progress && (
        <motion.div
          className="case-loading"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          initial={{ opacity: 0, y: 6, x: '-50%' }}
          animate={{ opacity: 1, y: 0, x: '-50%', transition: { delay: 0.35, duration: 0.2 } }}
          exit={{ opacity: 0, y: 6, x: '-50%', transition: { duration: 0.2 } }}
        >
          <span className="case-loading-text">
            {label}
            <span>
              {progress.done} / {progress.total} · {(progress.bytes / 1024 / 1024).toFixed(1)} MB · {percent}%
            </span>
          </span>
          <span className="case-loading-bar">
            <span style={{ width: `${progress.share * 100}%` }} />
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
