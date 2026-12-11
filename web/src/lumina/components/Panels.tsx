// Ported from lumina-lyrics/src/components/Panels.tsx. The library and lyrics
// drawers are replaced by Liner's queue and lyric tools; settings and help
// keep lumina's layout and options.
import { type CSSProperties, type ReactNode } from 'react'
import { FONTS, ensureFont, fontLabel } from '../core/fonts'
import { currentOffsetMs, useStore, DEFAULT_SETTINGS, type FontId, type Settings } from '../core/store'
import { DEFAULT_PALETTE } from '../core/color'
import { STYLES, styleText } from '../styles/registry'
import { useT } from '../../i18n'
import { usePlayer } from '../../store/player'
import { IClose } from './Icons'

export function Drawer({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  const t = useT()
  const set = useStore((s) => s.set)
  return (
    <div className={'drawer' + (wide ? ' wide' : '')} onWheel={(e) => e.stopPropagation()}>
      <div className="drawer-head">
        <h3>{title}</h3>
        <button className="ib" onClick={() => set({ panel: null })} aria-label={t('common.actions.close')}>
          <IClose />
        </button>
      </div>
      <div className="drawer-body">{children}</div>
    </div>
  )
}

function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return (
    <section className="sec">
      <div className="sec-title">
        {title}
        {hint && <span>{hint}</span>}
      </div>
      {children}
    </section>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  fmt,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  fmt?: (v: number) => string
}) {
  return (
    <label className="slider">
      <span className="sl-l">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
        style={{ '--v': (value - min) / (max - min) } as CSSProperties}
      />
      <span className="sl-v">{fmt ? fmt(value) : value}</span>
    </label>
  )
}

function Toggle({
  label,
  value,
  onChange,
  hint,
}: {
  label: string
  value: boolean
  onChange: (v: boolean) => void
  hint?: string
}) {
  return (
    <button className={'toggle' + (value ? ' on' : '')} onClick={() => onChange(!value)}>
      <span className="tg-l">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <span className="tg-sw" />
    </button>
  )
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, l]) => (
        <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  )
}

const PRESET_COLORS = ['#ff4f9a', '#2aa7ff', '#35e08b', '#ffcc00', '#ff6a3d', '#b26bff', '#00f0ff', '#ffffff']

export function SettingsPanel() {
  const t = useT()
  const s = useStore((st) => st.settings)
  const set = useStore((st) => st.setSetting)
  const reset = useStore((st) => st.set)
  const setOffset = useStore((st) => st.setOffset)
  useStore((st) => st.settings.offsets) // re-render when the offset changes
  const offset = currentOffsetMs()
  const pal = usePlayer((st) => st.palette) ?? DEFAULT_PALETTE
  const up =
    <K extends keyof Settings>(k: K) =>
    (v: Settings[K]) =>
      set(k, v)

  return (
    <Drawer title={t('lyrics.lumina.settings.title')}>
      <Section title={t('lyrics.lumina.settings.styleSection')} hint={t('lyrics.lumina.settings.styleHint')}>
        <div className="style-grid">
          {STYLES.map((st) => {
            const txt = styleText(st.id, t)
            return (
              <button
                key={st.id}
                className={'style-card' + (s.style === st.id ? ' on' : '')}
                onClick={() => set('style', st.id)}
                style={{ '--sw': st.swatch } as CSSProperties}
              >
                <span className="sc-sw" />
                <span className="sc-name">
                  {txt.name}
                  <kbd>{st.key}</kbd>
                </span>
                <span className="sc-en">{st.en}</span>
                <span className="sc-desc">{txt.desc}</span>
              </button>
            )
          })}
        </div>
        {s.style === 'ktv' && (
          <div style={{ marginTop: 12 }}>
            <Seg
              value={s.ktvMode}
              options={[
                ['track', t('lyrics.lumina.settings.ktvPreferTrack')],
                ['algorithm', t('lyrics.lumina.settings.ktvAlgorithm')],
              ]}
              onChange={up('ktvMode')}
            />
          </div>
        )}
        {s.style === 'lab' && (
          <div style={{ marginTop: 12 }}>
            <Seg
              value={s.labMode}
              options={[
                ['particles', t('lyrics.lumina.settings.labParticles')],
                ['liquid', t('lyrics.lumina.settings.labLiquid')],
                ['kinetic', t('lyrics.lumina.settings.labKinetic')],
              ]}
              onChange={up('labMode')}
            />
          </div>
        )}
      </Section>

      <Section title={t('lyrics.lumina.settings.fontSection')} hint={t('lyrics.lumina.settings.fontHint')}>
        <div className="font-list">
          {(['auto', ...Object.keys(FONTS)] as FontId[]).map((f) => {
            if (f !== 'auto') ensureFont(f)
            return (
              <button
                key={f}
                className={'font-item' + (s.font === f ? ' on' : '')}
                onClick={() => set('font', f)}
                style={{ fontFamily: f === 'auto' ? undefined : FONTS[f].stack }}
              >
                <span className="fi-sample">{f === 'auto' ? t('lyrics.lumina.settings.fontAutoSample') : '光の歌 Lumina'}</span>
                <span className="fi-name">{f === 'auto' ? t('lyrics.lumina.settings.fontAutoName') : fontLabel(f, t)}</span>
              </button>
            )
          })}
        </div>
        <Slider
          label={t('lyrics.lumina.settings.fontSize')}
          value={s.fontScale}
          min={0.6}
          max={1.6}
          step={0.05}
          onChange={up('fontScale')}
          fmt={(v) => `${Math.round(v * 100)}%`}
        />
        <Slider
          label={t('lyrics.lumina.settings.fontWeight')}
          value={s.weight}
          min={-4}
          max={1}
          step={1}
          onChange={up('weight')}
          fmt={(v) => (v > 0 ? `+${v * 100}` : `${v * 100}`)}
        />
        <Toggle
          label={t('lyrics.lumina.settings.pangu')}
          hint={t('lyrics.lumina.settings.panguHint')}
          value={s.pangu}
          onChange={up('pangu')}
        />
      </Section>

      <Section title={t('lyrics.lumina.settings.colorSection')}>
        <div className="colors">
          <button
            className={'cdot auto' + (s.accent === null ? ' on' : '')}
            onClick={() => set('accent', null)}
            title={t('lyrics.lumina.settings.followCover')}
          >
            <span style={{ background: `conic-gradient(${pal.colors.concat(pal.colors[0]).join(',')})` }} />
          </button>
          {[...new Set([pal.vibrant, ...pal.colors.slice(0, 3), ...PRESET_COLORS])].map((c) => (
            <button key={c} className={'cdot' + (s.accent === c ? ' on' : '')} onClick={() => set('accent', c)}>
              <span style={{ background: c }} />
            </button>
          ))}
          <label className="cdot custom" title={t('lyrics.lumina.settings.customColor')}>
            <input type="color" value={s.accent ?? pal.vibrant} onChange={(e) => set('accent', e.target.value)} />
            <span>+</span>
          </label>
        </div>
      </Section>

      <Section title={t('lyrics.lumina.settings.animSection')}>
        <Slider
          label={t('lyrics.lumina.settings.intensity')}
          value={s.intensity}
          min={0}
          max={2}
          step={0.05}
          onChange={up('intensity')}
          fmt={(v) => `${Math.round(v * 100)}%`}
        />
        <Seg
          value={s.bgMode}
          options={[
            ['auto', t('lyrics.lumina.settings.bgAuto')],
            ['cover', t('lyrics.lumina.settings.bgCover')],
            ['palette', t('lyrics.lumina.settings.bgPalette')],
            ['solid', t('lyrics.lumina.settings.bgSolid')],
          ]}
          onChange={up('bgMode')}
        />
        <Slider
          label={t('lyrics.lumina.settings.bgDim')}
          value={s.bgDim}
          min={0}
          max={0.9}
          step={0.05}
          onChange={up('bgDim')}
          fmt={(v) => `${Math.round(v * 100)}%`}
        />
        <Toggle label={t('lyrics.lumina.settings.spectrum')} value={s.showSpectrum} onChange={up('showSpectrum')} />
      </Section>

      <Section title={t('lyrics.lumina.settings.lyricsDisplay')}>
        <Toggle label={t('lyrics.lumina.settings.showTranslation')} hint="T" value={s.showTranslation} onChange={up('showTranslation')} />
        <Toggle label={t('lyrics.lumina.settings.showRoman')} value={s.showRoman} onChange={up('showRoman')} />
      </Section>

      <Section title={t('lyrics.lumina.settings.syncSection')} hint={t('lyrics.lumina.settings.syncHint')}>
        <Slider
          label={t('lyrics.lumina.settings.personalOffset')}
          value={offset}
          min={-5000}
          max={5000}
          step={10}
          onChange={(v) => setOffset(v)}
          fmt={(v) => `${v > 0 ? '+' : ''}${(v / 1000).toFixed(2)}s`}
        />
        <div className="row-btns">
          {[-500, -100, -10, 10, 100, 500].map((d) => (
            <button key={d} className="chip" onClick={() => setOffset(offset + d)}>
              {d > 0 ? '+' : ''}
              {d}ms
            </button>
          ))}
          <button className="chip" onClick={() => setOffset(0)}>
            {t('lyrics.panel.resetZero')}
          </button>
        </div>
        <p className="tip">{t('lyrics.lumina.settings.syncTip')}</p>
        <Toggle
          label={t('lyrics.lumina.settings.latencyComp')}
          hint={t('lyrics.lumina.settings.latencyCompHint')}
          value={s.latencyComp}
          onChange={up('latencyComp')}
        />
      </Section>

      <Section title={t('lyrics.lumina.settings.perfSection')}>
        <Seg
          value={s.perf}
          options={[
            ['high', t('lyrics.lumina.settings.perfHigh')],
            ['balanced', t('lyrics.lumina.settings.perfBalanced')],
            ['eco', t('lyrics.lumina.settings.perfEco')],
          ]}
          onChange={up('perf')}
        />
      </Section>
      <button
        className="chip wide"
        onClick={() =>
          reset({
            settings: { ...DEFAULT_SETTINGS, style: s.style, offsets: s.offsets },
          })
        }
      >
        {t('lyrics.lumina.settings.restoreDefaults')}
      </button>
    </Drawer>
  )
}

export function HelpPanel() {
  const t = useT()
  const keys: [string, string][] = [
    ['Space', t('lyrics.lumina.help.space')],
    ['← / →', t('lyrics.lumina.help.leftRight')],
    ['↑ / ↓', t('lyrics.lumina.help.upDown')],
    ['1 – 0', t('lyrics.lumina.help.numbers')],
    ['[ / ]', t('lyrics.lumina.help.brackets')],
    ['Y', t('lyrics.lumina.help.tapSync')],
    ['T', t('lyrics.lumina.help.trans')],
    ['B', t('lyrics.lumina.help.booklet')],
    ['F', t('lyrics.lumina.help.fullscreen')],
    ['S / L / P', t('lyrics.lumina.help.panels')],
    ['M', t('lyrics.lumina.help.mute')],
    ['Esc', t('lyrics.lumina.help.esc')],
  ]
  return (
    <Drawer title={t('lyrics.lumina.help.title')}>
      <div className="keys">
        {keys.map(([k, d]) => (
          <div key={k} className="key-row">
            <kbd>{k}</kbd>
            <span>{d}</span>
          </div>
        ))}
      </div>
      <p className="tip">{t('lyrics.lumina.help.formatsTip')}</p>
    </Drawer>
  )
}
