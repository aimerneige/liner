// The lyrics font list: built-in fonts, the server's font folder and fonts
// kept in this browser.
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'
import { FONTS, ensureFont, fontLabel, isBuiltinFont } from '../core/fonts'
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
  useCustomFonts,
  type CustomFamily,
} from '../core/customFonts'
import { useStore, type BuiltinFontId, type FontId } from '../core/store'
import { useT } from '../../i18n'

const SAMPLE = '光の歌 Lumina'

function fmtSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function FontPicker({ value, onChange }: { value: FontId; onChange: (f: FontId) => void }) {
  const t = useT()
  const { server, local, cached, status } = useCustomFonts()
  const toast = useStore((s) => s.toast)
  const fileInput = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)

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

  const custom = (f: CustomFamily, source: 'server' | 'local') => {
    const st = status[f.key]
    const preview = source === 'local' || kept(f)
    const detail =
      st === 'error'
        ? t('lyrics.lumina.settings.fontLoadFailed')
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
        onClick={() => onChange(f.key)}
        style={{ fontFamily: preview && st === 'ready' ? `"${cssFamily(f.key)}", var(--ui-font)` : undefined }}
      >
        <span className="fi-sample">{SAMPLE}</span>
        <span className="fi-name">
          {customLabel(f)}
          <em>{detail}</em>
        </span>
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
  const current =
    value === 'auto'
      ? { sample: t('lyrics.lumina.settings.fontAutoSample'), name: t('lyrics.lumina.settings.fontAutoName'), family: undefined }
      : isBuiltinFont(value)
        ? (ensureFont(value), { sample: SAMPLE, name: fontLabel(value, t), family: FONTS[value].stack })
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
        <span className="fi-name">{current.name}</span>
      </span>
      <ChevronDown size={16} className="font-chevron" />
    </button>
  )
  if (!open) return <div className="font-picker">{summary}</div>

  return (
    <div className="font-picker">
      {summary}
      <div className="font-list">
        <button className={'font-item' + (value === 'auto' ? ' on' : '')} onClick={() => onChange('auto')}>
          <span className="fi-sample">{t('lyrics.lumina.settings.fontAutoSample')}</span>
          <span className="fi-name">{t('lyrics.lumina.settings.fontAutoName')}</span>
        </button>
      </div>

      <div className="font-group">{t('lyrics.lumina.settings.fontBuiltin')}</div>
      <div className="font-list">
        {(Object.keys(FONTS) as BuiltinFontId[]).map((f) => {
          ensureFont(f)
          return (
            <button key={f} className={'font-item' + (value === f ? ' on' : '')} onClick={() => onChange(f)} style={{ fontFamily: FONTS[f].stack }}>
              <span className="fi-sample">{SAMPLE}</span>
              <span className="fi-name">{fontLabel(f, t)}</span>
            </button>
          )
        })}
      </div>

      {!!server?.length && (
        <>
          <div className="font-group">
            {t('lyrics.lumina.settings.fontServer')}
            <span>{t('lyrics.lumina.settings.fontServerHint')}</span>
          </div>
          <div className="font-list">{server.map((f) => custom(f, 'server'))}</div>
          {Object.keys(cached).length > 0 && (
            <button className="font-link" onClick={() => void clearServerFontCache()}>
              {t('lyrics.lumina.settings.fontClearCache')}
            </button>
          )}
        </>
      )}

      <div className="font-group">
        {t('lyrics.lumina.settings.fontLocal')}
        <span>{t('lyrics.lumina.settings.fontLocalHint')}</span>
      </div>
      <div className="font-list">
        {local?.map((f) => custom(f, 'local'))}
        <button className="font-item font-add" onClick={() => fileInput.current?.click()}>
          <Plus size={16} />
          <span>{t('lyrics.lumina.settings.fontUpload')}</span>
        </button>
      </div>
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
