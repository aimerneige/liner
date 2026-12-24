import { useEffect, useState } from 'react'
import { api, type LyricsPayload } from '../api/client'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'

/** Skipping through songs should not ask for each of them. */
const DELAY = 800

/** what was found for the songs asked about since the page was opened, each once */
const asked = new Map<string, Promise<LyricsPayload | undefined>>()

/** Someone deleted the song's lyrics: do not fetch the same ones again. */
export function keepWithoutLyrics(songId: string) {
  asked.set(songId, Promise.resolve(undefined))
}

function lookUp(songId: string) {
  const known = asked.get(songId)
  if (known) return known
  const found = api.fillLyrics(songId).then(
    (r) => {
      // a source did not answer: ask again the next time the song plays
      if (r.result.status === 'error') asked.delete(songId)
      return r.lyrics
    },
    () => {
      asked.delete(songId)
      return undefined
    },
  )
  asked.set(songId, found)
  return found
}

/**
 * While lyrics are on screen (`shown`), looks online for those of the playing
 * song if it has none; the server saves a reliable match. Never asks about
 * other songs. Returns whether it is looking.
 */
export function useAutoLyrics(shown: boolean) {
  const songId = usePlayer((s) => s.queue[s.index]?.id)
  const missing = usePlayer((s) => {
    const p = s.lyricsPayload
    return s.lyricsStatus === 'none' && !s.previewing && !!p && !p.found && !p.kind && !p.instrumental
  })
  const allowed = useUI((s) => !!s.me?.canEdit && !!s.me.autoLyrics)
  const [looking, setLooking] = useState(false)
  const on = shown && missing && allowed

  useEffect(() => {
    if (!on || !songId) return
    let live = true
    const timer = setTimeout(async () => {
      setLooking(true)
      const found = await lookUp(songId)
      if (!live) return
      setLooking(false)
      if (!found) return
      usePlayer.getState().setLyricsPayload(found)
      usePlayer.getState().patchSong(songId, { hasLyrics: true })
    }, DELAY)
    return () => {
      live = false
      clearTimeout(timer)
      setLooking(false)
    }
  }, [on, songId])
  return looking
}
