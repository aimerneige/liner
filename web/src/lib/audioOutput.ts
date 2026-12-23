import { create } from 'zustand'
import { engine } from '../audio/engine'
import { t } from '../i18n'
import { toast } from '../store/ui'
import { client } from './desktop'

const KEY = 'liner.output'
const POLL = 5000

export interface AudioOutput {
  id: string
  name: string
}

interface OutputState {
  /** null: whatever the system plays on */
  chosen: AudioOutput | null
  devices: AudioOutput[]
}

function saved(): AudioOutput | null {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? 'null') as AudioOutput | null
    return o?.id && o.name ? o : null
  } catch {
    return null
  }
}

export const useAudioOutput = create<OutputState>(() => ({ chosen: saved(), devices: [] }))

async function list(): Promise<AudioOutput[]> {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => [])
  // Chrome lists the system's choice a second time, under names of its own
  return all
    .filter((d) => d.kind === 'audiooutput' && d.label && d.deviceId && !['default', 'communications'].includes(d.deviceId))
    .map((d) => ({ id: d.deviceId, name: d.label }))
}

/** Plays on the chosen device while it is there, and on the system's otherwise. */
async function apply() {
  const devices = await list()
  useAudioOutput.setState({ devices })
  const { chosen } = useAudioOutput.getState()
  const there = chosen && devices.some((d) => d.id === chosen.id)
  try {
    await engine.setSink(there ? chosen.id : '')
  } catch {
    await engine.setSink('').catch(() => {})
    return false
  }
  return true
}

export async function chooseOutput(chosen: AudioOutput | null) {
  if (chosen) localStorage.setItem(KEY, JSON.stringify(chosen))
  else localStorage.removeItem(KEY)
  useAudioOutput.setState({ chosen })
  if (!(await apply())) toast(t('desktop.output.failed'), 'error')
}

/**
 * Only in the desktop client: a browser names the devices only to pages that
 * may use the microphone.
 */
export function watchOutputs() {
  if (!client || !navigator.mediaDevices) return
  void apply()
  navigator.mediaDevices.addEventListener('devicechange', () => void apply())
  // Chrome does not always tell, for one when a Bluetooth or network device of
  // PulseAudio comes and goes on Linux.
  const ids = (l: AudioOutput[]) => l.map((d) => d.id).join()
  setInterval(async () => {
    if (!useAudioOutput.getState().chosen) return
    if (ids(await list()) !== ids(useAudioOutput.getState().devices)) void apply()
  }, POLL)
}
