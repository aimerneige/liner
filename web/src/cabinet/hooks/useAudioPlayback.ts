// Liner version of cd-cabinet's useAudioPlayback: same interface, but the
// audio is Liner's player (one engine for the CDP-01 player, the player bar
// and Now Playing), so a disc keeps playing after the viewer is put away.
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import type { Album, AlbumDisc } from '../types/album'
import { usePlayer } from '../../store/player'
import { engine } from '../../audio/engine'
import { songs } from '../liner'

/** the disc currently loaded in the CDP-01 player */
const useLoaded = create<{ album: Album | null; disc: AlbumDisc | null; pending: number | null }>(() => ({
  album: null,
  disc: null,
  pending: null,
}))

function discSongs(disc: AlbumDisc) {
  return disc.tracks.map((t) => songs.get(t.id)).filter((s) => s !== undefined)
}

function useCurrentTime(active: boolean) {
  const [time, setTime] = useState(() => engine.audio.currentTime)
  useEffect(() => {
    if (!active) return
    const update = () => setTime(engine.audio.currentTime)
    update()
    const a = engine.audio
    a.addEventListener('timeupdate', update)
    a.addEventListener('seeked', update)
    a.addEventListener('emptied', update)
    return () => {
      a.removeEventListener('timeupdate', update)
      a.removeEventListener('seeked', update)
      a.removeEventListener('emptied', update)
    }
  }, [active])
  return time
}

export function useAudioPlayback() {
  const loaded = useLoaded()
  const current = usePlayer((s) => s.queue[s.index])
  const playing = usePlayer((s) => s.playing)
  const duration = usePlayer((s) => s.duration)
  const volume = usePlayer((s) => s.volume)
  const P = usePlayer.getState()

  // The disc stays "in the player" while Liner plays one of its tracks (or
  // while it waits to start); playing something else elsewhere ejects it.
  const playingIndex = loaded.disc && current ? loaded.disc.tracks.findIndex((t) => t.id === current.id) : -1
  const inPlayer = !!loaded.disc && (playingIndex >= 0 || loaded.pending !== null)
  const trackIndex = loaded.pending ?? Math.max(0, playingIndex)
  const currentTime = useCurrentTime(inPlayer)

  useEffect(() => {
    if (loaded.disc && !inPlayer) useLoaded.setState({ album: null, disc: null, pending: null })
  }, [loaded.disc, inPlayer])

  function start(disc: AlbumDisc, index: number) {
    const list = discSongs(disc)
    if (!list.length) return
    useLoaded.setState({ pending: null })
    P.playList(list, Math.min(index, list.length - 1))
  }

  return {
    album: inPlayer ? loaded.album : null,
    disc: inPlayer ? loaded.disc : null,
    trackIndex,
    playing: inPlayer && loaded.pending === null && playing,
    currentTime: loaded.pending !== null ? 0 : currentTime,
    duration: loaded.pending !== null ? 0 : duration,
    volume,
    error: '',
    /** put a disc in the player without starting it (the transfer animation runs first) */
    loadDisc(album: Album, disc: AlbumDisc, index: number) {
      useLoaded.setState({ album, disc, pending: index })
    },
    selectTrack(index: number) {
      const { disc } = useLoaded.getState()
      if (!disc || index < 0 || index >= disc.tracks.length) return
      if (playingIndex >= 0) P.jump(usePlayer.getState().index + (index - playingIndex))
      else start(disc, index)
    },
    play() {
      const { disc, pending } = useLoaded.getState()
      if (disc && pending !== null) start(disc, pending)
      else if (!usePlayer.getState().playing) P.toggle()
    },
    playPause() {
      const { disc, pending } = useLoaded.getState()
      if (disc && pending !== null) start(disc, pending)
      else P.toggle()
    },
    stop() {
      engine.pause()
      if (engine.audio.readyState) engine.seek(0)
    },
    eject() {
      if (playingIndex >= 0) {
        engine.pause()
        if (engine.audio.readyState) engine.seek(0)
      }
      useLoaded.setState({ album: null, disc: null, pending: null })
    },
    seek(time: number) {
      P.seek(time)
    },
    setVolume(v: number) {
      P.setVolume(v)
    },
  }
}

export type AudioPlayback = ReturnType<typeof useAudioPlayback>

export const hasAudio = (trackId: string | undefined) => !!trackId && songs.has(trackId)
