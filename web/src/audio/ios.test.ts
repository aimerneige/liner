import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isIOS } from './ios'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'

describe('isIOS', () => {
  it.each([
    [IPHONE, 5, true],
    [MAC, 5, true], // an iPad
    [MAC, 0, false],
    ['Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36', 5, false],
  ])('%s with %i touch points', (userAgent, maxTouchPoints, ios) => {
    expect(isIOS({ userAgent, maxTouchPoints })).toBe(ios)
  })
})

describe('the engine', () => {
  const made = vi.fn()
  const load = async (ua: string) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
    return (await import('./engine')).engine
  }
  beforeEach(() => {
    vi.resetModules()
    made.mockReset()
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          made()
          throw new Error('not in jsdom')
        }
      },
    )
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('plays without WebAudio on iOS, but for karaoke', async () => {
    const engine = await load(IPHONE)
    await engine.play()
    expect(made).not.toHaveBeenCalled()
    engine.setKaraoke(true)
    expect(made).toHaveBeenCalledOnce()
  })

  it('mutes the element itself on iOS', async () => {
    const engine = await load(IPHONE)
    engine.setVolume(0)
    expect(engine.audio.muted).toBe(true)
    engine.setVolume(1)
    expect(engine.audio.muted).toBe(false)
  })

  it('uses WebAudio elsewhere', async () => {
    const engine = await load(MAC)
    await engine.play()
    expect(made).toHaveBeenCalledOnce()
  })
})
