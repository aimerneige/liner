// The lyrics font list: built-in fonts, the server's font folder and fonts
// kept in this browser.
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'
import { FONTS, HOYO_GLYPHS_URL, builtinStack, ensureFont, fontLabel, isBuiltinFont } from '../core/fonts'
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
import { FONT_LANGS, type FontLang } from '../core/fontLang'
import { useStore, type BuiltinFontId, type FontId } from '../core/store'
import { useT } from '../../i18n'

const SAMPLE = '光の歌 Lumina'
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

type LangTab = 'all' | FontLang | 'hoyo'

export function FontPicker({ value, onChange }: { value: FontId; onChange: (f: FontId) => void }) {
  const t = useT()
  const { server, local, cached, status, downloads } = useCustomFonts()
  const toast = useStore((s) => s.toast)
  const showHoyo = useStore((s) => s.settings.hoyoFonts)
  const fileInput = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<LangTab>('all')

  useEffect(() => {
    void refreshServerFonts()
    void refreshLocalFonts()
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
        toast(t('lyrics.lumina.settings.fontAdded', { names: r.added.map((k) => customLabel(fams.find((f) => f.key === k) ?? { family: k.slice(6) })).join('、') }))
        onChange(r.added[0])
      }
      if (r.failed.length) toast(t('lyrics.lumina.settings.fontAddFailed', { files: r.failed.join('、') }))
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
        <span className="fi-sample">{SAMPLE}</span>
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
  const chosenDownload = isBuiltinFont(value) || value === 'auto' ? undefined : downloads[value]
  const current =
    value === 'auto'
      ? { sample: t('lyrics.lumina.settings.fontAutoSample'), name: t('lyrics.lumina.settings.fontAutoName'), family: undefined }
      : isBuiltinFont(value)
        ? (ensureFont(value),
          {
            sample: FONTS[value].group === 'hoyo' ? HOYO_SAMPLE : SAMPLE,
            name: fontLabel(value, t),
            family: builtinStack(value, 'var(--ui-font)'),
          })
        : {
            sample: SAMPLE,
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
        <span className="fi-sample">{current.sample}</span>
        <span className="fi-name">
          {current.name}
          {chosenDownload && <em>{downloadText(chosenDownload)}</em>}
        </span>
        {chosenDownload && <ProgressBar d={chosenDownload} />}
      </span>
      <ChevronDown size={16} className="font-chevron" />
    </button>
  )
  if (!open) return <div className="font-picker">{summary}</div>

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
    <div className="font-picker">
      {summary}
      <div className="font-list">
        <button className={'font-item' + (value === 'auto' ? ' on' : '')} onClick={() => onChange('auto')}>
          <span className="fi-sample">{t('lyrics.lumina.settings.fontAutoSample')}</span>
          <span className="fi-name">{t('lyrics.lumina.settings.fontAutoName')}</span>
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
          return (
            <button key={f} className={'font-item' + (value === f ? ' on' : '')} onClick={() => onChange(f)} style={{ fontFamily: FONTS[f].stack }}>
              <span className="fi-sample">{SAMPLE}</span>
              <span className="fi-name">{fontLabel(f, t)}</span>
            </button>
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
