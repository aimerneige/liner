// Ported from lumina-lyrics/src/components/Panels.tsx. The library and lyrics
// drawers are replaced by Liner's queue and lyric tools; settings and help
// keep lumina's layout and options.
import { plainPlayback } from '../../audio/ios'
import { type CSSProperties, type ReactNode } from 'react'
import { Check, ChevronRight, Keyboard } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FontPicker } from './FontPicker'
import { usePhotos } from '../../store/photos'
import { useStore, CD_FONTS, DEFAULT_SETTINGS, STYLE_KEYS, type BgMode, type CDFontId, type Settings } from '../core/store'
import { DEFAULT_PALETTE } from '../core/color'
import { STYLES, styleById, styleText } from '../styles/registry'
import { STYLE_OPTIONS } from '../styles/options'
import { useI18n, useT } from '../../i18n'
import { TRANSLATION_LANGS, langName, parseTranslationPref, translationName, translationPrefOf } from '../../lyrics/langs'
import { usePlayer } from '../../store/player'
import { IClose, StyleLogo } from './Icons'
import { Select } from '../../components/Select'
import { useUI } from '../../store/ui'
import { markSongLanguage } from '../../lib/songLanguage'
import { SONG_LANGS, type SongLang } from '../core/songLang'
import { ColorPicker } from '../../components/ColorPicker'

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

function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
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

/** Which translation to show, of those a song has: a language, and AI's where it has both. */
function TranslationLangRow() {
  const { t, locale } = useI18n()
  const pref = useStore((st) => st.settings.translationPref)
  const setSetting = useStore((st) => st.setSetting)
  const list = usePlayer((st) => st.lyricsPayload?.translations) ?? []
  const shown = usePlayer((st) => st.lyricsTranslation)
  const have = list.map((tr) => translationPrefOf(tr, list))
  const prefs = [...new Set([...have, ...TRANSLATION_LANGS, ...(pref === 'auto' ? [] : [pref])])]
  const label = (p: string) => translationName(parseTranslationPref(p), locale)
  const auto = t('lyrics.translations.auto', { lang: langName(locale, locale) })
  return (
    <div className="tr-pref">
      <div className="tr-pref-label">
        {t('lyrics.translations.show')}
        <span>{shown ? t('lyrics.translations.showing', { lang: translationName(shown, locale) }) : t('lyrics.translations.none')}</span>
      </div>
      <Select<string>
        className="tr-pref-select"
        aria-label={t('lyrics.translations.show')}
        value={pref}
        options={[
          { value: 'auto', label: auto },
          ...prefs.map((p) => ({ value: p, label: have.includes(p) ? `${label(p)} ✓` : label(p), text: label(p) })),
        ]}
        onChange={(v) => setSetting('translationPref', v)}
      />
    </div>
  )
}

/** The playing song's language, which picks its fonts; editors can set it. */
function SongLangRow() {
  const t = useT()
  const info = useStore((st) => st.songLang)
  const song = usePlayer((st) => st.queue[st.index])
  const canEdit = useUI((st) => st.me?.canEdit ?? false)
  if (!song) return null
  const name = (l: SongLang) => t(`lyrics.lumina.settings.songLangName.${l}`)
  const detected = info ? `${name(info.lang)} · ${t(`lyrics.lumina.settings.songLangFrom.${info.source}`)}` : t('lyrics.lumina.settings.songLangNone')
  const own = song.languageSource === 'song' && song.language ? (song.language as SongLang) : ''
  return (
    <div className="song-lang">
      <div className="song-lang-label">
        {t('lyrics.lumina.settings.songLang')}
        <span>{t('lyrics.lumina.settings.songLangHint')}</span>
      </div>
      {canEdit ? (
        <Select<SongLang | ''>
          className="song-lang-select"
          aria-label={t('lyrics.lumina.settings.songLang')}
          value={own}
          display={detected}
          options={[
            { value: '', label: t('lyrics.lumina.settings.songLangAuto') },
            ...SONG_LANGS.map((l) => ({ value: l, label: name(l) })),
          ]}
          onChange={(l) => void markSongLanguage(song, l)}
        />
      ) : (
        <span className="song-lang-value">{detected}</span>
      )}
    </div>
  )
}

export function SettingsPanel() {
  const t = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const s = useStore((st) => st.settings)
  const set = useStore((st) => st.setSetting)
  const reset = useStore((st) => st.set)
  const pal = usePlayer((st) => st.palette) ?? DEFAULT_PALETTE
  const opt = STYLE_OPTIONS[s.style]
  const hasLyrics = usePlayer((st) => !!st.lyrics?.lines.length)
  const showMeterOption = opt.spectrum && (hasLyrics || s.style === 'cd' || s.style === 'prism')
  const songLang = useStore((st) => st.songLang)
  const translationLang = useStore((st) => st.translationLang)
  // a style that shows photos, set to them, for a song that has none
  const photoMode = opt.bg[0]?.includes('photo') && (s.bgMode === 'photo' || s.bgMode === 'auto')
  const noPhotos = usePhotos((st) => st.photos?.length === 0 && st.key !== '')
  const bgLabel = (m: BgMode) =>
    t(
      m === 'auto'
        ? 'lyrics.lumina.settings.bgAuto'
        : m === 'photo'
          ? 'lyrics.lumina.settings.bgPhoto'
          : m === 'cover'
          ? 'lyrics.lumina.settings.bgCover'
          : m === 'palette'
            ? 'lyrics.lumina.settings.bgPalette'
            : 'lyrics.lumina.settings.bgSolid',
    )
  const up =
    <K extends keyof Settings>(k: K) =>
    (v: Settings[K]) =>
      set(k, v)

  return (
    <Drawer title={t('lyrics.lumina.settings.title')}>
      <Section title={t('lyrics.lumina.settings.styleSection')}>
        <StyleLink />
        {s.style === 'cd' && (
          <div className="cd-display-mode" style={{ marginTop: 12 }}>
            <Seg
              value={s.cdDisplay === 'segment' ? 'segment' : 'matrix'}
              options={[
                ['matrix', t('lyrics.lumina.cd.displayMatrix')],
                ['segment', t('lyrics.lumina.cd.displaySegment')],
              ]}
              onChange={up('cdDisplay')}
            />
          </div>
        )}
        {s.style === 'tape' && !plainPlayback && (
          <Toggle
            label={t('lyrics.lumina.tape.sound')}
            hint={t('lyrics.lumina.tape.soundHint')}
            value={s.tapeSound}
            onChange={up('tapeSound')}
          />
        )}
      </Section>

      <Section
        title={t('lyrics.lumina.settings.fontSection')}
        hint={s.style === 'cd' ? t('lyrics.lumina.cd.bitmapHint') : t('lyrics.lumina.settings.fontHint')}
      >
        {s.style === 'cd' && (
          <div className="cd-font">
            <Seg value={s.cdFont} options={Object.entries(CD_FONTS) as [CDFontId, string][]} onChange={up('cdFont')} />
            {s.cdFont !== 'unifont' && (
              <Toggle
                label={t('lyrics.lumina.cd.fontFallback')}
                hint={t('lyrics.lumina.cd.fontFallbackHint')}
                value={s.cdFontFallback}
                onChange={up('cdFontFallback')}
              />
            )}
          </div>
        )}
        {opt.font && (
          <>
            <SongLangRow />
            <div className="font-role">{t('lyrics.lumina.settings.lyricFont')}</div>
            <FontPicker value={s.font} lang={songLang?.lang} onChange={(f) => f !== 'same' && set('font', f)} />
            <div className="font-role">
              {t('lyrics.lumina.settings.translationFont')}
              <span>{t('lyrics.lumina.settings.translationFontHint')}</span>
            </div>
            <FontPicker value={s.translationFont} lang={translationLang ?? songLang?.lang} forTranslation onChange={(f) => set('translationFont', f)} />
          </>
        )}
        <Slider
          label={t('lyrics.lumina.settings.fontSize')}
          value={s.fontScale}
          min={0.6}
          max={1.6}
          step={0.05}
          onChange={up('fontScale')}
          fmt={(v) => `${Math.round(v * 100)}%`}
        />
        {opt.weight && (
          <Slider
            label={t('lyrics.lumina.settings.fontWeight')}
            value={s.weight}
            min={-4}
            max={1}
            step={1}
            onChange={up('weight')}
            fmt={(v) => (v > 0 ? `+${v * 100}` : `${v * 100}`)}
          />
        )}
        {opt.pangu && (
          <Toggle
            label={t('lyrics.lumina.settings.pangu')}
            hint={t('lyrics.lumina.settings.panguHint')}
            value={s.pangu}
            onChange={up('pangu')}
          />
        )}
      </Section>

      {opt.accent && (
        <Section title={t('lyrics.lumina.settings.colorSection')}>
          <div className="colors">
            <button
              className={'cdot auto' + (s.accent === null ? ' on' : '')}
              onClick={() => set('accent', null)}
              title={t('lyrics.lumina.settings.followCover')}
            >
              <span
                style={{
                  background: `conic-gradient(${pal.colors.concat(pal.colors[0]).join(',')})`,
                }}
              />
            </button>
            {[...new Set([pal.vibrant, ...pal.colors.slice(0, 3), ...PRESET_COLORS])].map((c) => (
              <button key={c} className={'cdot' + (s.accent === c ? ' on' : '')} onClick={() => set('accent', c)}>
                <span style={{ background: c }} />
              </button>
            ))}
            <ColorPicker className="cdot custom" title={t('lyrics.lumina.settings.customColor')} aria-label={t('lyrics.lumina.settings.customColor')}
              value={s.accent ?? pal.vibrant} onChange={(v) => set('accent', v)}>
              <span>+</span>
            </ColorPicker>
          </div>
        </Section>
      )}

      <Section title={t(opt.bg.length || opt.bgDim ? 'lyrics.lumina.settings.animSection' : 'lyrics.lumina.settings.motionSection')}>
        {opt.motion === 'scale' ? (
          <Slider
            label={t('lyrics.lumina.settings.intensity')}
            value={s.intensity}
            min={0}
            max={2}
            step={0.05}
            onChange={up('intensity')}
            fmt={(v) => `${Math.round(v * 100)}%`}
          />
        ) : (
          <Toggle label={t('lyrics.lumina.settings.motion')} value={s.intensity > 0} onChange={(on) => set('intensity', on ? 1 : 0)} />
        )}
        {opt.beatSync && (
          <Toggle
            label={t('lyrics.lumina.settings.beatSync')}
            hint={t('lyrics.lumina.settings.beatSyncHint')}
            value={s.beatSync}
            onChange={up('beatSync')}
          />
        )}
        {opt.bg.length > 0 && (
          <Seg
            value={(opt.bg.find((g) => g.includes(s.bgMode)) ?? opt.bg[0])[0]}
            options={opt.bg.map((g) => [g[0], bgLabel(g[0])] as [BgMode, string])}
            onChange={up('bgMode')}
          />
        )}
        {photoMode && noPhotos && <p className="style-hint bg-photo-hint">{t('lyrics.lumina.settings.bgPhotoNone')}</p>}
        {opt.bgDim && (
          <Slider
            label={t('lyrics.lumina.settings.bgDim')}
            value={s.bgDim}
            min={0}
            max={0.9}
            step={0.05}
            onChange={up('bgDim')}
            fmt={(v) => `${Math.round(v * 100)}%`}
          />
        )}
        {showMeterOption && <Toggle label={t('lyrics.lumina.settings.spectrum')} value={s.showSpectrum} onChange={up('showSpectrum')} />}
      </Section>

      <Section title={t('lyrics.lumina.settings.lyricsDisplay')}>
        <Toggle label={t('lyrics.lumina.settings.showTranslation')} hint="T" value={s.showTranslation} onChange={up('showTranslation')} />
        {s.showTranslation && <TranslationLangRow />}
        <Toggle label={t('lyrics.lumina.settings.showRoman')} value={s.showRoman} onChange={up('showRoman')} />
      </Section>

      <button
        className="chip wide"
        onClick={() => {
          reset({ panel: null })
          if (!location.state?.nowPlaying) usePlayer.getState().setNowPlaying(false)
          navigate('/settings/playback', { replace: !!location.state?.nowPlaying })
        }}
      >
        {t('lyrics.lumina.settings.moreSettings')}
      </button>
      <button
        className="chip wide"
        onClick={() =>
          reset({
            // only the effect options shown here: the rest live on the settings page
            settings: {
              ...DEFAULT_SETTINGS,
              style: s.style,
              offsets: s.offsets,
              perf: s.perf,
              latencyComp: s.latencyComp,
              ktvMode: s.ktvMode,
            },
          })
        }
      >
        {t('lyrics.lumina.settings.restoreDefaults')}
      </button>
    </Drawer>
  )
}

function StyleLink() {
  const t = useT()
  const current = styleById(useStore((s) => s.settings.style))
  return (
    <button className="style-link" onClick={() => useStore.getState().set({ panel: 'styles' })}>
      <StyleLogo style={current} />
      <span>
        {styleText(current.id, t).name}
        <small>{t('lyrics.lumina.controls.styleTitle')}</small>
      </span>
      <ChevronRight size={16} />
    </button>
  )
}

export function StylePanel() {
  const t = useT()
  const { style, styleKeys } = useStore((s) => s.settings)
  const setSetting = useStore((s) => s.setSetting)
  const owners = new Map(STYLES.map(({ id }) => [styleKeys[id], id]))
  return (
    <Drawer title={t('lyrics.lumina.controls.styleTitle')} wide>
      <p className="style-hint">{t('lyrics.lumina.settings.styleHint')}</p>
      <div className="style-picker">
        {STYLES.map((def) => {
          const { id } = def
          const { name, desc } = styleText(id, t)
          const label = t('lyrics.lumina.settings.styleKey', { name })
          return (
            <div className={'style-row' + (style === id ? ' on' : '')} key={id}>
              <button className="sp-chip" data-style={id} aria-pressed={style === id} onClick={() => useStore.getState().selectStyle(id)}>
                <StyleLogo style={def} />
                <span>
                  {name}
                  {style === id && <Check size={15} />}
                  <small>{desc}</small>
                </span>
              </button>
              <Select
                className="style-key"
                bare
                title={label}
                aria-label={label}
                value={styleKeys[id] ?? ''}
                display={styleKeys[id] ? <kbd>{styleKeys[id]}</kbd> : <Keyboard size={18} />}
                onChange={(key) => {
                  const keys = { ...styleKeys }
                  if (key) keys[id] = key
                  else delete keys[id]
                  setSetting('styleKeys', keys)
                }}
                options={[
                  { value: '', label: t('lyrics.lumina.settings.unbound') },
                  ...STYLE_KEYS.map((key) => {
                    const owner = owners.get(key)
                    const taken = !!owner && owner !== id
                    return {
                      value: key,
                      text: key,
                      disabled: taken,
                      label: taken ? key + ' · ' + styleText(owner, t).name : key,
                    }
                  }),
                ]}
              />
            </div>
          )
        })}
      </div>
    </Drawer>
  )
}

export function HelpPanel() {
  const t = useT()
  const keys: [string, string][] = [
    ['Space', t('lyrics.lumina.help.space')],
    ['← / →', t('lyrics.lumina.help.leftRight')],
    ['↑ / ↓', t('lyrics.lumina.help.upDown')],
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
      <StyleLink />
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
