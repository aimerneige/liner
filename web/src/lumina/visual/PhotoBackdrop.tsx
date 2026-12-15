import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { BackdropPhoto } from '../core/types'

interface Props {
  photos: BackdropPhoto[]
  /** no slow zoom (reduced motion, or the motion switch off) */
  still?: boolean
  /** seconds each photo stays */
  interval?: number
  className?: string
}

/**
 * Where each set of photos was left: a style remounts with every song, and
 * the next song of the same album goes on with the next photo instead of
 * starting over.
 */
const cursors = new Map<string, number>()

/** layer keys, unique across sets so a new set still cross-fades */
let seq = 0

const setKey = (photos: BackdropPhoto[]) => photos.map((p) => p.url).join('|')

/** a copy large enough for a screen, not the original upload */
const screenUrl = (url: string) => (url.startsWith('/api/assets/') ? url + (url.includes('?') ? '&' : '?') + 'size=2048' : url)

/** zoom directions the photos take turns with */
const DRIFTS = ['pb-drift-a', 'pb-drift-b', 'pb-drift-c', 'pb-drift-d']

function load(src: string): Promise<void> {
  const img = new Image()
  img.src = src
  return img.decode().catch(() => undefined)
}

/** whether a photo fills the screen when cropped, or would lose too much of itself */
/**
 * What a style with a photo background shows: the photos, 'wait' while they
 * load (so the cover does not flash up first), or null for its usual
 * background. 'photo' is the setting's default ('auto' too).
 */
export function backdropPhotos(track: { photos?: BackdropPhoto[] }, bgMode: string): BackdropPhoto[] | 'wait' | null {
  if (bgMode !== 'photo' && bgMode !== 'auto') return null
  if (!track.photos) return 'wait'
  return track.photos.length ? track.photos : null
}

export function fills(photo: { width: number; height: number }, screen: { width: number; height: number }) {
  if (!photo.width || !photo.height || !screen.width || !screen.height) return true
  const r = photo.width / photo.height / (screen.width / screen.height)
  return r > 0.72 && r < 1.4
}

function useScreen() {
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  useEffect(() => {
    const on = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

/**
 * Uploaded photos behind the lyrics, one after another with a slow cross-fade
 * and a gentle zoom. A photo far from the screen's shape is shown whole over
 * a blurred copy of itself instead of being cropped.
 */
export function PhotoBackdrop({ photos, still = false, interval = 14, className }: Props) {
  const key = setKey(photos)
  const screen = useScreen()
  const [shown, setShown] = useState<{ index: number; n: number } | null>(null)
  const photosRef = useRef(photos)
  photosRef.current = photos

  useEffect(() => {
    const list = photosRef.current
    if (!list.length) return
    let alive = true
    let timer = 0
    const start = ((cursors.get(key) ?? -1) + 1) % list.length
    const show = async (index: number) => {
      await load(screenUrl(list[index].url))
      if (!alive) return
      cursors.set(key, index)
      setShown({ index, n: seq++ })
      if (list.length > 1) timer = window.setTimeout(() => void show((index + 1) % list.length), interval * 1000)
    }
    void show(start)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [key, interval])

  const p = shown && photos[shown.index]
  const drift = shown ? DRIFTS[shown.n % DRIFTS.length] : ''
  return (
    <div className={'photo-bg ' + (className ?? '')} style={{ '--pb-life': `${interval + 4}s` } as React.CSSProperties}>
      <AnimatePresence initial={false}>
        {shown && p && (
          <motion.div
            key={shown.n}
            className={'pb-layer' + (still ? '' : ' ' + drift)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: still ? 1.2 : 2.4, ease: 'easeInOut' }}
          >
            {fills(p, screen) ? (
              <img className="pb-fill" src={screenUrl(p.url)} alt="" draggable={false} />
            ) : (
              <>
                <img className="pb-blur" src={screenUrl(p.url)} alt="" draggable={false} />
                <img className="pb-whole" src={screenUrl(p.url)} alt="" draggable={false} />
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
