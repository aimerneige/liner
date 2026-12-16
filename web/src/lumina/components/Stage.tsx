import { Component, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import gsap from 'gsap'
import { usePrefersReducedMotion } from '../core/hooks'
import { useStore, type StyleId } from '../core/store'
import { styleById, styleText } from '../styles/registry'
import type { StyleProps } from '../styles/common'
import { t as translate, useT } from '../../i18n'
import { StyleLogo } from './Icons'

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

/**
 * Hosts the active visual style and performs a cinematic "iris" transition
 * between styles: the next style's logo and name appear over a curtain,
 * the old scene unmounts behind it (freeing GPU resources), then the
 * curtain dissolves to reveal the new scene.
 */
export function Stage(props: Omit<StyleProps, 'settings'>) {
  const t = useT()
  const settings = useStore((s) => s.settings)
  const songLang = useStore((s) => s.songLang?.lang)
  const reduced = usePrefersReducedMotion()
  const still = reduced || settings.intensity === 0
  const [shown, setShown] = useState<StyleId>(settings.style)
  const curtain = useRef<HTMLDivElement>(null)
  const busy = useRef<gsap.core.Timeline | null>(null)
  const target = useRef(settings.style)
  const next = styleById(settings.style)
  const nextText = styleText(next.id, t)

  useEffect(() => {
    if (settings.style === shown && !busy.current) return
    target.current = settings.style
    const el = curtain.current
    if (still || !el) {
      busy.current?.kill()
      busy.current = null
      if (el) gsap.set(el, { display: 'none', opacity: 1, scale: 1 })
      setShown(settings.style)
      return
    }
    busy.current?.kill()
    // start downloading the style chunk right away; the curtain waits for it
    let ready = false
    const loading = next.load().then(
      () => (ready = true),
      () => (ready = true), // error panel will be shown by StyleBoundary
    )
    const tl = gsap.timeline()
    busy.current = tl
    tl.set(el, { display: 'flex', opacity: 1, scale: 1 })
      .fromTo(
        el,
        { clipPath: 'circle(0% at 50% 50%)' },
        { clipPath: 'circle(75% at 50% 50%)', duration: 0.55, ease: 'power3.inOut' },
      )
      .fromTo(
        el.querySelectorAll('.cu-txt > *'),
        { y: 30, opacity: 0, filter: 'blur(8px)' },
        { y: 0, opacity: 1, filter: 'blur(0px)', stagger: 0.06, duration: 0.45, ease: 'power3.out' },
        0.15,
      )
      .add(() => setShown(target.current))
      .to({}, { duration: 0.35 })
      .addPause('+=0', () => {
        if (!ready) el.classList.add('waiting')
        void loading.then(() =>
          // give React a couple of frames to mount the new scene behind the curtain
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              el.classList.remove('waiting')
              if (busy.current === tl) tl.resume()
            }),
          ),
        )
      })
      .to(el.querySelectorAll('.cu-txt > *'), { y: -20, opacity: 0, stagger: 0.04, duration: 0.3, ease: 'power2.in' })
      .to(el, { opacity: 0, scale: 1.08, duration: 0.55, ease: 'power2.out' }, '-=0.1')
      .set(el, { display: 'none', opacity: 1, scale: 1 })
      .add(() => {
        busy.current = null
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.style, still, next])

  useEffect(() => () => {
    busy.current?.kill()
    busy.current = null
  }, [])

  const def = styleById(shown)
  const defTxt = styleText(def.id, t)
  const Comp = def.comp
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
          <div className="stage-layer" key={shown + props.track.id}>
            <Comp {...props} settings={reduced ? { ...settings, intensity: 0 } : settings} />
          </div>
        </Suspense>
      </StyleBoundary>
      <div className="curtain" ref={curtain} style={{ background: next.curtain }}>
        <div className="cu-txt">
          <div className="cu-brand">
            <StyleLogo style={next} plain />
            <div className="cu-en">{next.en}</div>
          </div>
          <div className="cu-name">{nextText.name}</div>
          <div className="cu-desc">{nextText.desc}</div>
          <div className="cu-wait">
            <i />
          </div>
        </div>
      </div>
    </div>
  )
}
