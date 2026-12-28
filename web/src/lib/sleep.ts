import { create } from 'zustand'
import { engine } from '../audio/engine'

/**
 * Stops playing after this song, after this album, or at a time. Not kept
 * over a reload, which stops the music anyway.
 */
export type Sleep = { kind: 'song' } | { kind: 'album' } | { kind: 'time'; at: number; minutes: number }

/** seconds in which the sound fades before the time is up */
const FADE = 10

export const useSleep = create<{ sleep: Sleep | null }>(() => ({ sleep: null }))

let timer: ReturnType<typeof setTimeout> | undefined
let fading = false

export function setSleep(sleep: Sleep | null) {
  if (fading) {
    fading = false
    // still sounding only if somebody changed their mind
    engine.endFade(engine.audio.paused ? 0.5 : 0)
  }
  if (sleep !== useSleep.getState().sleep) useSleep.setState({ sleep })
  tickSleep()
}

export const sleepIn = (minutes: number) => setSleep({ kind: 'time', minutes, at: Date.now() + minutes * 60_000 })

/** Whether to stop once this song has ended; `last`: it is the album's last. */
export function stopsAfter(last: boolean) {
  const { sleep } = useSleep.getState()
  return sleep?.kind === 'song' || (sleep?.kind === 'album' && last)
}

/**
 * Looks at the time. Besides the timer, the player calls this while a song
 * plays: timers of a page in the background may come late.
 */
export function tickSleep() {
  clearTimeout(timer)
  const { sleep } = useSleep.getState()
  if (sleep?.kind !== 'time') return
  const left = sleep.at - Date.now()
  if (left <= 0) {
    engine.pause()
    return setSleep(null)
  }
  if (left <= FADE * 1000 && !fading && !engine.audio.paused) {
    fading = true
    engine.fadeOut(left / 1000)
  }
  timer = setTimeout(tickSleep, left > FADE * 1000 ? left - FADE * 1000 : left)
}
