import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client'

const POLL = 1500
/** how often to look for music that came in, which may have been read between two looks */
const EXPECT = 8

/**
 * How far reading the music has got, or undefined when it is not being read.
 * Looks while active, until there is music and none is being read. onDone is
 * called when that comes about, or once if it was so at the first look and yet
 * the list is empty: it was asked for too early.
 *
 * When added goes up, music came in that will be read shortly; back at 0, it
 * is on the list.
 */
export function useScan(active: boolean, empty: boolean, onDone: () => void, added = 0) {
  const [scan, setScan] = useState<{ songs: number }>()
  const done = useRef(onDone)
  useEffect(() => void (done.current = onDone))
  const running = !!scan
  const late = useRef(false)
  const known = useRef(0)
  useEffect(() => {
    let expect = added > known.current ? EXPECT : 0
    known.current = added
    if (!active && !running && !expect) return
    const stop = new AbortController()
    let timer = 0
    let seen = running
    let before: number | undefined
    const look = async () => {
      const s = await api.scan(stop.signal).catch(() => undefined)
      if (stop.signal.aborted) return
      if (s?.scanning) {
        seen = true
        setScan({ songs: s.songs })
      } else if (s && !s.songs) {
        // about to begin, or an empty folder that someone may fill
        seen = true
        setScan(undefined)
      } else if (s && expect && !seen && s.songs === (before ??= s.songs)) {
        // not begun yet, or over already without a new song
        if (!--expect) return done.current()
      } else if (s) {
        if (expect) seen = true
        setScan(undefined)
        if (seen || (empty && s.songs > 0 && !late.current)) {
          late.current = true
          done.current()
        }
        return
      }
      if (s || seen) timer = window.setTimeout(look, POLL)
    }
    void look()
    return () => {
      stop.abort()
      clearTimeout(timer)
    }
    // running only keeps the look-outs going when active ends meanwhile
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, empty, added])
  return scan
}
