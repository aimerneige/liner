// The lyrics font list: built-in fonts, the server's font folder and fonts
// kept in this browser.
import { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'
import {
  FONTS,
  HOYO_GLYPHS_URL,
  builtinStack,
  ensureFont,
  fontFamilies,
  fontLabel,
  isBuiltinFont,
  resolveTranslationFont,
  styleFaceNames,
  styleStack,
  translationFontId,
  type TranslationFont,
} from '../core/fonts'
import {
  FONT_FILE_ACCEPT,
  addLocalFonts,
  clearServerFontCache,
  cssFamily,
  customLabel,
  ensureCustomFont,
  refreshLocalFonts,
  refreshServerFonts,
  removeLocalFont,
  retryCustomFont,
  useCustomFonts,
  type CustomFamily,
  type Download,
} from '../core/customFonts'
import { downloadWebFonts, missingFonts, refreshWebFonts, useWebFonts } from '../core/webFonts'
import { FONT_LANGS, type FontLang } from '../core/fontLang'
import { useStore, type BuiltinFontId } from '../core/store'
import type { SongLang } from '../core/songLang'
import { serverErrorMessage, useI18n } from '../../i18n'
import { useUI } from '../../store/ui'

const SAMPLE = '光の歌 Lumina'
/** the sample in the language the font is picked for */
const SAMPLES: Record<SongLang, string> = {
  'zh-Hans': '光落在夜晚的街道',
  'zh-Hant': '光落在夜晚的街道上',
  ja: '光の歌 Lumina',
  ko: '빛의 노래 Lumina',
  en: 'Lumina Lyrics',
}
const HOYO_SAMPLE = 'Lumina Lyrics'

function fmtSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const percent = (d: Download) => (d.total > 0 ? Math.min(100, Math.floor((d.loaded / d.total) * 100)) : 0)

function ProgressBar({ d }: { d: Download }) {
  return (
    <span className="font-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(d)}>
      <span style={{ width: `${percent(d)}%` }} />
    </span>
  )
}

/** Says that a font is not on the server yet, and lets an administrator download it. */
function MissingFonts({ families }: { families: string[] }) {
  const { t, locale } = useI18n()
  const status = useWebFonts((s) => s.status)
  const isAdmin = useUI((s) => !!s.me?.isAdmin)
  const toast = useStore((s) => s.toast)
  const [busy, setBusy] = useState(false)
  const fonts = missingFonts(status, families)
  if (!fonts.length) return null
  const names = fonts.map((f) => f.family).join(locale.startsWith('zh') || locale === 'ja' ? '、' : ', ')
  const job = status?.job
  const waiting = !!job?.running && fonts.every((f) => job.queue.includes(f.id))
  const size = fonts.reduce((n, f) => n + f.size, 0)
  const get = async () => {
    setBusy(true)
    try {
      await downloadWebFonts(fonts)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="font-missing" role="status">
      <span>
        {t('lyrics.lumina.settings.fontMissing', { fonts: names })} {!isAdmin && t('lyrics.lumina.settings.fontMissingReader')}
      </span>
      {waiting ? (
        <>
          <span>{t('lyrics.lumina.settings.fontDownloading', { percent: percent(job), loaded: fmtSize(job.loaded), total: fmtSize(job.total) })}</span>
          <ProgressBar d={job} />
        </>
      ) : (
        isAdmin && (
          <>
            {job?.error && <span>{serverErrorMessage(job.error)}</span>}
            <button className="font-link" disabled={busy} onClick={() => void get()}>
              {t('lyrics.lumina.settings.fontGet', { size: fmtSize(size) })}
            </button>
          </>
        )
      )}
    </div>
  )
}

type LangTab = 'all' | FontLang | 'hoyo'

/**
 * The font list. For translations it also offers following the lyrics' font;
 * lang is the language of what it is picked for, which the samples are in.
 */
export function FontPicker({
  value,
  onChange,
  lang,
  forTranslation,
}: {
  value: TranslationFont
  onChange: (f: TranslationFont) => void
  lang?: SongLang | null
  forTranslation?: boolean
}) {
  const { t, locale } = useI18n()
  const listSep = locale.startsWith('zh') || locale === 'ja' ? '、' : ', '
  const style = useStore((s) => s.settings.style)
  const lyricFont = useStore((s) => s.settings.font)
  const sample = lang ? SAMPLES[lang] : SAMPLE
  const sampleLang = lang ?? undefined
  const autoName = lang
    ? `${t('lyrics.lumina.settings.fontAutoSample')} · ${t('lyrics.lumina.settings.fontAutoFaces', { faces: styleFaceNames(style, lang).join(' + ') })}`
    : t('lyrics.lumina.settings.fontAutoName')
  const { server, local, cached, status, downloads } = useCustomFonts()
  const webFonts = useWebFonts((s) => s.status)
  const toast = useStore((s) => s.toast)
  const showHoyo = useStore((s) => s.settings.hoyoFonts)
  const fileInput = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<LangTab>('all')

  useEffect(() => {
    void refreshServerFonts()
    void refreshLocalFonts()
    void refreshWebFonts()
  }, [])

  const kept = (f: CustomFamily) => f.faces.some((face) => cached[face.id])
  // Preview a server font only once it is in this browser: opening the list
  // should not download every font in the folder.
  useEffect(() => {
    if (!open) return
    for (const f of server ?? []) if (kept(f)) void ensureCustomFont(f.key).catch(() => {})
    for (const f of local ?? []) void ensureCustomFont(f.key).catch(() => {})
  }, [open, server, local, cached])

  const add = async (files: File[]) => {
    if (!files.length) return
    try {
      const r = await addLocalFonts(files)
      if (r.added.length) {
        const fams = useCustomFonts.getState().local ?? []
        toast(t('lyrics.lumina.settings.fontAdded', { names: r.added.map((k) => customLabel(fams.find((f) => f.key === k) ?? { family: k.slice(6) })).join(listSep) }))
        onChange(r.added[0])
      }
      if (r.failed.length) toast(t('lyrics.lumina.settings.fontAddFailed', { files: r.failed.join(listSep) }))
    } catch {
      toast(t('lyrics.lumina.settings.fontQuota'))
    }
  }

  const downloadText = (d: Download) =>
    t('lyrics.lumina.settings.fontDownloading', { percent: percent(d), loaded: fmtSize(d.loaded), total: fmtSize(d.total) })

  const custom = (f: CustomFamily, source: 'server' | 'local') => {
    const st = status[f.key]
    const dl = downloads[f.key]
    const preview = source === 'local' || kept(f)
    const detail =
      st === 'error'
        ? t('lyrics.lumina.settings.fontLoadFailed')
        : dl
          ? downloadText(dl)
          : [
            f.faces.length > 1 ? t('lyrics.lumina.settings.fontFaces', { count: f.faces.length }) : null,
            source === 'local'
              ? fmtSize(f.size)
              : t(kept(f) ? 'lyrics.lumina.settings.fontKept' : 'lyrics.lumina.settings.fontDownloadOnUse', { size: fmtSize(f.size) }),
          ]
            .filter(Boolean)
            .join(' · ')
    const button = (
      <button
        key={f.key}
        className={'font-item' + (value === f.key ? ' on' : '')}
        onClick={() => {
          retryCustomFont(f.key)
          onChange(f.key)
        }}
        style={{ fontFamily: preview && st === 'ready' ? `"${cssFamily(f.key)}", var(--ui-font)` : undefined }}
      >
        <span className="fi-sample" lang={sampleLang}>{sample}</span>
        <span className="fi-name">
          {customLabel(f)}
          <em>{detail}</em>
        </span>
        {dl && <ProgressBar d={dl} />}
      </button>
    )
    if (source === 'server') return button
    return (
      <div className="font-row" key={f.key}>
        {button}
        <button
          className="ib font-remove"
          aria-label={t('lyrics.lumina.settings.fontRemove', { name: customLabel(f) })}
          title={t('lyrics.lumina.settings.fontRemove', { name: customLabel(f) })}
          onClick={() => {
            if (value === f.key) onChange('auto')
            void removeLocalFont(f.key)
          }}
        >
          <X size={14} />
        </button>
      </div>
    )
  }

  const all = [...(server ?? []), ...(local ?? [])]
  const chosen = all.find((f) => f.key === value)
  const chosenDownload = isBuiltinFont(value) || value === 'auto' || value === 'same' ? undefined : downloads[value]
  const current =
    value === 'auto'
      ? { sample, name: autoName, family: styleStack(style, lang) }
      : value === 'same'
        ? { sample, name: t('lyrics.lumina.settings.fontSame'), family: resolveTranslationFont('same', lyricFont, style, lang) }
      : isBuiltinFont(value)
        ? (ensureFont(value),
          {
            sample: FONTS[value].group === 'hoyo' ? HOYO_SAMPLE : sample,
            name: fontLabel(value, t),
            family: builtinStack(value, 'var(--ui-font)'),
          })
        : {
            sample,
            name: chosen ? customLabel(chosen) : value.slice(value.indexOf(':') + 1),
            family: status[value] === 'ready' ? `"${cssFamily(value)}", var(--ui-font)` : undefined,
          }

  const summary = (
    <button
      className={'font-item font-current' + (open ? ' open' : '')}
      aria-expanded={open}
      aria-label={t(open ? 'lyrics.lumina.settings.fontCollapse' : 'lyrics.lumina.settings.fontExpand')}
      onClick={() => setOpen((o) => !o)}
    >
      <span className="font-current-text" style={{ fontFamily: current.family }}>
        <span className="fi-sample" lang={sampleLang}>{current.sample}</span>
        <span className="fi-name">
          {current.name}
          {chosenDownload && <em>{downloadText(chosenDownload)}</em>}
        </span>
        {chosenDownload && <ProgressBar d={chosenDownload} />}
      </span>
      <ChevronDown size={16} className="font-chevron" />
    </button>
  )
  const missing = <MissingFonts families={fontFamilies(translationFontId(value, lyricFont, lang), style, lang)} />
  if (!open)
    return (
      <div className="font-picker" data-role={forTranslation ? 'translation' : 'lyrics'}>
        {summary}
        {value !== 'same' && missing}
      </div>
    )

  // Language tabs: only those with a font, and the one picked even when it empties.
  const allBuiltins = Object.keys(FONTS) as BuiltinFontId[]
  const builtins = allBuiltins.filter((f) => !FONTS[f].group)
  const hoyoFonts = showHoyo ? allBuiltins.filter((f) => FONTS[f].group === 'hoyo') : []
  // the HoYoverse tab goes away with its setting
  const active: LangTab = tab === 'hoyo' && !hoyoFonts.length ? 'all' : tab
  const inTab = (langs: FontLang[]) => active === 'all' || (active !== 'hoyo' && langs.includes(active))
  const counts = new Map<FontLang, number>()
  for (const f of builtins) for (const l of FONTS[f].langs) counts.set(l, (counts.get(l) ?? 0) + 1)
  for (const f of all) counts.set(f.lang, (counts.get(f.lang) ?? 0) + 1)
  const tabs: LangTab[] = ['all', ...FONT_LANGS.filter((l) => counts.has(l) || l === active), ...(hoyoFonts.length ? (['hoyo'] as const) : [])]
  const shownBuiltins = builtins.filter((f) => inTab(FONTS[f].langs))
  const shownServer = (server ?? []).filter((f) => inTab([f.lang]))
  const shownLocal = (local ?? []).filter((f) => inTab([f.lang]))

  return (
    <div className="font-picker" data-role={forTranslation ? 'translation' : 'lyrics'}>
      {summary}
      {!(isBuiltinFont(value) && shownBuiltins.includes(value)) && missing}
      <div className="font-list">
        {forTranslation && (
          <button
            className={'font-item' + (value === 'same' ? ' on' : '')}
            onClick={() => onChange('same')}
            style={{ fontFamily: resolveTranslationFont('same', lyricFont, style, lang) }}
          >
            <span className="fi-sample" lang={sampleLang}>
              {sample}
            </span>
            <span className="fi-name">
              {t('lyrics.lumina.settings.fontSame')}
              <em>{t('lyrics.lumina.settings.fontSameHint')}</em>
            </span>
          </button>
        )}
        <button className={'font-item' + (value === 'auto' ? ' on' : '')} onClick={() => onChange('auto')} style={{ fontFamily: styleStack(style, lang) }}>
          <span className="fi-sample" lang={sampleLang}>
            {sample}
          </span>
          <span className="fi-name">{autoName}</span>
        </button>
      </div>

      <div className="font-tabs" role="tablist" aria-label={t('lyrics.lumina.settings.fontLangs')}>
        {tabs.map((l) => (
          <button key={l} role="tab" aria-selected={active === l} className={'font-tab' + (active === l ? ' on' : '')} onClick={() => setTab(l)}>
            {t(`lyrics.lumina.settings.fontLang.${l}`)}
          </button>
        ))}
      </div>

      {shownBuiltins.length > 0 && <div className="font-group">{t('lyrics.lumina.settings.fontBuiltin')}</div>}
      <div className="font-list">
        {shownBuiltins.map((f) => {
          ensureFont(f)
          const [absent] = missingFonts(webFonts, (FONTS[f].families ?? []).slice(0, 1))
          return (
            <Fragment key={f}>
              <button className={'font-item' + (value === f ? ' on' : '')} onClick={() => onChange(f)} style={{ fontFamily: FONTS[f].stack }}>
                <span className="fi-sample" lang={sampleLang}>{sample}</span>
                <span className="fi-name">
                  {fontLabel(f, t)}
                  {absent && <em>{t('lyrics.lumina.settings.fontNotDownloaded', { size: fmtSize(absent.size) })}</em>}
                </span>
              </button>
              {/* where it was just picked, as the list is long */}
              {value === f && missing}
            </Fragment>
          )
        })}
      </div>

      {active === 'hoyo' && (
        <>
          <div className="font-group">
            {t('lyrics.lumina.settings.fontHoyo')}
            <span>{t('lyrics.lumina.settings.fontHoyoHint')}</span>
          </div>
          <div className="font-list">
            {hoyoFonts.map((f) => {
              ensureFont(f)
              return (
                <button key={f} className={'font-item' + (value === f ? ' on' : '')} onClick={() => onChange(f)} style={{ fontFamily: builtinStack(f, 'var(--ui-font)') }}>
                  <span className="fi-sample">{HOYO_SAMPLE}</span>
                  <span className="fi-name">{fontLabel(f, t)}</span>
                </button>
              )
            })}
          </div>
          <a className="font-link" href={HOYO_GLYPHS_URL} target="_blank" rel="noreferrer">
            {t('lyrics.lumina.settings.fontHoyoSource')}
          </a>
        </>
      )}

      {shownServer.length > 0 && (
        <>
          <div className="font-group">
            {t('lyrics.lumina.settings.fontServer')}
            <span>{t('lyrics.lumina.settings.fontServerHint')}</span>
          </div>
          <div className="font-list">{shownServer.map((f) => custom(f, 'server'))}</div>
          {Object.keys(cached).length > 0 && (
            <button className="font-link" onClick={() => void clearServerFontCache()}>
              {t('lyrics.lumina.settings.fontClearCache')}
            </button>
          )}
        </>
      )}

      {active !== 'hoyo' && (
        <>
          <div className="font-group">
            {t('lyrics.lumina.settings.fontLocal')}
            <span>{t('lyrics.lumina.settings.fontLocalHint')}</span>
          </div>
          <div className="font-list">
            {shownLocal.map((f) => custom(f, 'local'))}
            <button className="font-item font-add" onClick={() => fileInput.current?.click()}>
              <Plus size={16} />
              <span>{t('lyrics.lumina.settings.fontUpload')}</span>
            </button>
          </div>
        </>
      )}
      <input
        ref={fileInput}
        type="file"
        accept={FONT_FILE_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          void add(files)
        }}
      />
    </div>
  )
}
