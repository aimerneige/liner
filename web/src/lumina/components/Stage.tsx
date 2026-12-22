import { Component, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { usePrefersReducedMotion } from '../core/hooks'
import { useStore, type StyleId } from '../core/store'
import { styleById, styleText } from '../styles/registry'
import type { StyleProps } from '../styles/common'
import { t as translate, useT } from '../../i18n'

/** Catches lazy-chunk load failures (e.g. dev server stopped) instead of leaving a black screen. */
class StyleBoundary extends Component<{ children: ReactNode; name: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="stage-error">
        <div className="se-title">{translate('lyrics.lumina.stage.loadFailed', { name: this.props.name })}</div>
        <div className="se-msg">{this.state.error.message}</div>
        <div className="se-hint">{translate('lyrics.lumina.stage.devHint')}</div>
        <button className="wl-btn" onClick={() => location.reload()}>
          {translate('lyrics.lumina.stage.reload')}
        </button>
      </div>
    )
  }
}

/** how long the old scene takes to fade out; matches the transition in index.css */
const FADE_MS = 180
/** how long to hold the old scene for a style that is still downloading */
const HOLD_MS = 250

/** Mounted beside a scene, so it only runs once that scene is really there: lets it fade in. */
function Arrival({ current, onReady }: { current: boolean; onReady: () => void }) {
  useEffect(() => {
    if (!current) return
    // a new scene does its heavy setup on mount; fade once its first frames are out
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(onReady)
    })
    return () => cancelAnimationFrame(raf)
  }, [current, onReady])
  return null
}

/**
 * Hosts the active visual style and fades between styles. The old scene is
 * unmounted before the new one mounts, so two WebGL scenes never coexist.
 */
export function Stage(props: Omit<StyleProps, 'settings'>) {
  const t = useT()
  const settings = useStore((s) => s.settings)
  const songLang = useStore((s) => s.songLang?.lang)
  const reduced = usePrefersReducedMotion()
  const still = reduced || settings.intensity === 0
  const [shown, setShown] = useState<StyleId>(settings.style)
  const [out, setOut] = useState(false)
  const arrive = useCallback(() => setOut(false), [])

  useEffect(() => {
    const style = settings.style
    if (style === shown) return
    if (still) {
      setShown(style)
      return
    }
    let live = true
    let swap = 0
    const leave = () => {
      if (!live || swap) return
      setOut(true)
      swap = window.setTimeout(() => setShown(style), FADE_MS)
    }
    // a slow download does not hold the old scene for long: the loading screen takes over
    const hold = window.setTimeout(leave, HOLD_MS)
    // a failed load is shown by StyleBoundary
    styleById(style).load().then(leave, leave)
    return () => {
      live = false
      clearTimeout(hold)
      clearTimeout(swap)
    }
  }, [settings.style, shown, still])

  const def = styleById(shown)
  const defTxt = styleText(def.id, t)
  // one component for as long as the style is shown, or it would remount when its chunk arrives
  const Comp = useMemo(() => def.comp(), [def])
  return (
    <div className="stage" data-still={still} data-perf={settings.perf} lang={songLang ?? undefined}>
      <StyleBoundary key={shown} name={defTxt.name}>
        <Suspense
          fallback={
            <div className="stage-loading">
              <div className="ld-orb" />
              <span>{t('lyrics.lumina.stage.loading', { name: defTxt.name })}</span>
            </div>
          }
        >
          <div className="stage-layer" key={shown + props.track.id} data-out={out || undefined}>
            <Comp {...props} settings={reduced ? { ...settings, intensity: 0 } : settings} />
          </div>
          <Arrival key={shown} current={shown === settings.style} onReady={arrive} />
        </Suspense>
      </StyleBoundary>
    </div>
  )
}
