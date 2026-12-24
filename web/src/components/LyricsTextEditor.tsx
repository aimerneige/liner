import { Check, FileUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { api, type LyricsPayload, type Song } from '../api/client'
import { useI18n } from '../i18n'
import { keepWithoutLyrics } from '../lyrics/auto'
import { TRANSLATION_LANGS, langName, translationKey, translationName, translationOptions, UNKNOWN_LANG } from '../lyrics/langs'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { confirmDialog } from './ConfirmDialog'
import { providerLabel } from './LyricsPanel'
import { Select } from './Select'
import './lyricspanel.css'

async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  for (const enc of ['utf-8', 'gb18030', 'shift_jis', 'big5']) {
    try {
      return new TextDecoder(enc, { fatal: true }).decode(buf)
    } catch {
      /* try next */
    }
  }
  return new TextDecoder().decode(buf)
}

/**
 * The lyric, its translations (per language one by people and one by AI) and romanization as text,
 * with file import; in the Now Playing drawer and the lyrics editor page.
 */
export function LyricsTextEditor({
  song,
  payload,
  shown: first,
  onShown,
  onSaved,
  onDirty,
  onDeleted,
}: {
  song: Pick<Song, 'id' | 'duration'>
  payload?: LyricsPayload
  /** the translation (its translationKey) to begin with; the one on screen if not given */
  shown?: string
  onShown?: (key: string) => void
  onSaved: (p: LyricsPayload) => void
  onDirty: (dirty: boolean) => void
  onDeleted?: () => void
}) {
  const { t, locale } = useI18n()
  const [content, setContent] = useState(payload?.content ?? '')
  const [translations, setTranslations] = useState<TrDraft[]>(() =>
    (payload?.translations ?? []).map(({ lang, content, ai }) => ({ lang, content, ai: !!ai })))
  // the translation on screen, else the first
  const [shown, setShown] = useState(() => {
    if (first) return first
    const tr = usePlayer.getState().lyricsTranslation ?? payload?.translations?.[0]
    return tr ? translationKey(tr) : ''
  })
  const show = (key: string) => {
    setShown(key)
    onShown?.(key)
  }
  const [romaji, setRomaji] = useState(payload?.romaji ?? '')
  const [instrumental, setInstrumental] = useState(payload?.instrumental ?? false)
  const [saving, setSaving] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const target = useRef<'content' | 'translation' | 'romaji'>('content')
  const current = translations.find((tr) => translationKey(tr) === shown) ?? translations[0]
  const patchTr = (patch: Partial<TrDraft>) =>
    setTranslations((list) => list.map((tr) => (tr === current ? { ...tr, ...patch } : tr)))
  // the server trims what it saves
  const changed = (a: string, b = '') => a.trim() !== b.trim()
  const dirty =
    changed(content, payload?.content) ||
    trKey(translations) !== trKey(payload?.translations ?? []) ||
    changed(romaji, payload?.romaji) ||
    instrumental !== (payload?.instrumental ?? false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => onDirty(dirty), [dirty])

  const save = async () => {
    setSaving(true)
    try {
      const p = await api.saveLyrics(song.id, {
        content,
        translations,
        romaji,
        instrumental,
        offsetMs: payload?.offsetMs ?? 0,
        source: payload?.stored ? payload.source : payload?.source === 'navidrome' ? 'navidrome' : 'manual',
        sourceId: payload?.sourceId,
        credits: payload?.credits,
      })
      onSaved(p)
      toast(t('lyrics.panel.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!(await confirmDialog(t('lyrics.panel.deleteConfirm'), { danger: true }))) return
    try {
      await api.deleteLyrics(song.id)
      keepWithoutLyrics(song.id)
      usePlayer.getState().patchSong(song.id, { hasLyrics: false })
      if (usePlayer.getState().current()?.id === song.id) await usePlayer.getState().reloadLyrics()
      onDeleted?.()
      toast(t('common.actions.deleted'))
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const importFile = (kind: typeof target.current) => {
    target.current = kind
    file.current?.click()
  }

  return (
    <div className="lp-edit">
      {payload?.found && (
        <div className="lp-source faint">
          {t('lyrics.panel.sourceLabel')}
          {payload.source === 'navidrome'
            ? t('lyrics.panel.sourceEmbedded')
            : providerLabel(payload.source ?? '', t)}
          {payload.updatedBy &&
            ` · ${t('lyrics.panel.updatedBy', { user: payload.updatedBy, time: new Date(payload.updatedAt!).toLocaleString(locale) })}`}
        </div>
      )}
      <input
        ref={file}
        type="file"
        hidden
        accept=".lrc,.ttml,.xml,.srt,.vtt,.txt,.yrc,.qrc"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const text = await readText(f)
          if (target.current === 'translation') patchTr({ content: text })
          else ({ content: setContent, romaji: setRomaji })[target.current](text)
        }}
      />
      <label className="field">
        <span className="lp-label">
          {t('lyrics.panel.lyricsLabel')} <span className="faint">{t('lyrics.panel.lyricsFormats')}</span>
          <span className="spacer" />
          <button className="btn sm ghost" onClick={() => importFile('content')}>
            <FileUp size={14} /> {t('lyrics.panel.importFile')}
          </button>
        </span>
        <textarea className="textarea" rows={12} value={content} onChange={(e) => setContent(e.target.value)} spellCheck={false} />
      </label>
      <div className="field lp-translations">
        <span className="lp-label">
          {t('lyrics.panel.translation')}
          <span className="faint">{t('lyrics.panel.translationHint')}</span>
        </span>
        <div className="lp-tr-bar">
          {current && (translations.length > 1 ? (
            <Select<string>
              className="btn sm"
              value={translationKey(current)}
              aria-label={t('lyrics.translations.language')}
              options={translationOptions(translations, locale)}
              onChange={show}
            />
          ) : (
            <strong>{translationName(current, locale)}</strong>
          ))}
          <Select<string>
            className="btn sm ghost"
            value=""
            bare
            aria-label={t('lyrics.translations.add')}
            display={<><Plus size={14} /> {t('lyrics.translations.add')}</>}
            options={langChoices(translations).map((l) => ({ value: l, label: langName(l, locale) }))}
            onChange={(lang) => {
              setTranslations((list) => [...list, { lang, content: '', ai: false }])
              show(translationKey({ lang }))
            }}
          />
          <span className="spacer" />
          {current && (
            <>
              <Select<string>
                className="btn sm ghost"
                value={current.lang}
                bare
                aria-label={t('lyrics.translations.relabel')}
                title={t('lyrics.translations.relabel')}
                display={<><Pencil size={14} />{current.lang === UNKNOWN_LANG && <> {t('lyrics.translations.relabel')}</>}</>}
                options={langChoices(translations, current).map((l) => ({ value: l, label: langName(l, locale) }))}
                onChange={(lang) => {
                  patchTr({ lang })
                  show(translationKey({ lang, ai: current.ai }))
                }}
              />
              <button className="btn sm ghost" onClick={() => importFile('translation')}>
                <FileUp size={14} /> {t('common.actions.import')}
              </button>
              <button
                className="btn sm ghost danger"
                aria-label={t('lyrics.translations.remove', { lang: translationName(current, locale) })}
                title={t('lyrics.translations.remove', { lang: translationName(current, locale) })}
                onClick={() => {
                  setTranslations((list) => list.filter((tr) => tr !== current))
                  show('')
                }}
              >
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
        {current && (
          <>
            <textarea
              className="textarea"
              rows={5}
              aria-label={`${t('lyrics.panel.translation')} · ${translationName(current, locale)}`}
              value={current.content}
              onChange={(e) => patchTr({ content: e.target.value })}
              spellCheck={false}
            />
            {current.lang === UNKNOWN_LANG && <div className="faint">{t('lyrics.translations.unknownHint')}</div>}
          </>
        )}
      </div>
      <label className="field">
        <span className="lp-label">
          {t('lyrics.panel.romaji')}
          <span className="spacer" />
          <button className="btn sm ghost" onClick={() => importFile('romaji')}>
            <FileUp size={14} /> {t('common.actions.import')}
          </button>
        </span>
        <textarea className="textarea" rows={4} value={romaji} onChange={(e) => setRomaji(e.target.value)} spellCheck={false} />
      </label>
      <label className="lp-check">
        <input type="checkbox" checked={instrumental} onChange={(e) => setInstrumental(e.target.checked)} /> {t('lyrics.panel.instrumentalCheck')}
      </label>
      <div className="lp-actions">
        {payload?.stored && (
          <button className="btn danger ghost" onClick={() => void remove()}>
            <Trash2 size={15} /> {t('common.actions.delete')}
          </button>
        )}
        <span className="spacer" />
        <button className="btn primary" onClick={() => void save()} disabled={saving || (!content.trim() && !instrumental)}>
          {saving ? <span className="spinner" /> : <Check size={16} />} {t('common.actions.save')}
        </button>
      </div>
    </div>
  )
}

interface TrDraft {
  lang: string
  content: string
  ai: boolean
}

// what saving would keep: the server drops empty translations and trims the rest
const trKey = (list: readonly { lang: string; content: string; ai?: boolean }[]) =>
  JSON.stringify(list.filter((tr) => tr.content.trim()).map((tr) => [tr.lang, tr.content.trim(), !!tr.ai]).sort())

/** languages a translation (`own`, or one to add by hand) can take: those no other of its kind has */
function langChoices(list: readonly TrDraft[], own?: TrDraft) {
  const taken = list.filter((tr) => tr !== own && tr.ai === !!own?.ai).map((tr) => tr.lang)
  return [...(own && !TRANSLATION_LANGS.includes(own.lang) ? [own.lang] : []), ...TRANSLATION_LANGS].filter((l) => !taken.includes(l))
}

