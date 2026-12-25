import { motion } from 'motion/react'
import { Check, ListChecks, RefreshCw, Search, Sparkles, SquarePen, Square, SquareCheck, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { api, ApiError, type LibraryLyricSong, type LyricsLibrary } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { Select } from '../../components/Select'
import { providerLabel } from '../../components/LyricsPanel'
import { useI18n } from '../../i18n'
import { canTranslate } from '../../lyrics/ai'
import { firstParam, lyricsFirstOptions, pickLyricsFirst, useLyricsFirst } from '../../lyrics/first'
import { TRANSLATION_LANGS, langName, translationKey, translationName, UNKNOWN_LANG } from '../../lyrics/langs'
import { buildLyrics } from '../../lyrics/load'
import { batchLLMs, llmConcurrency, useLLMs, useLoadLLMs } from '../../lyrics/models'
import { spread } from '../../lyrics/spread'
import { romanizeSong, translateSong } from '../../lyrics/translate'
import { usePlayer } from '../../store/player'
import { useUI } from '../../store/ui'
import { ModelSelect } from './ModelSelect'
import './lyrics.css'
import { springs } from '../../lib/motion'

interface Job {
  kind: 'match' | 'translate' | 'romanize'
  done: number
  total: number
  ok: number
  skipped: number
  failed: { title: string; error: string }[]
  running: boolean
}

const JOB_LABEL = { match: 'lyrics.manager.matching', translate: 'lyrics.manager.translating', romanize: 'lyrics.romaji.busy' } as const

const hasLang = (s: LibraryLyricSong, lang: string) => !!s.translations?.some((tr) => tr.lang === lang)
const translatable = (s: LibraryLyricSong) => !!s.lyrics && !s.kind && !s.lyrics.instrumental
/** AI can still translate it into `lang`, whether or not people did */
const aiOpen = (s: LibraryLyricSong, lang: string) => translatable(s) && !s.translations?.some((tr) => tr.ai && tr.lang === lang)
const romajiOpen = (s: LibraryLyricSong) => translatable(s) && !s.lyrics?.romaji
const matchable = (s: LibraryLyricSong) => !s.lyrics && !s.kind
const rematchable = (s: LibraryLyricSong) => !!s.lyrics && !s.kind

/**
 * One album's lyrics: what each song has, and work on several at once —
 * matching missing lyrics or those of another source, AI translation into one language and AI romanization.
 */
export function AlbumLyricsDialog({ albumId, title, onClose, onChanged }: {
  albumId: string
  title: string
  onClose: () => void
  onChanged: () => void
}) {
  const { t, locale } = useI18n()
  const [lib, setLib] = useState<LyricsLibrary>()
  const [error, setError] = useState('')
  const [lang, setLang] = useState<string>(locale)
  const [selected, setSelected] = useState<Set<string>>()
  useLoadLLMs()
  const llmReady = useLLMs((s) => s.llm?.ready)
  const netease = useUI((s) => !!s.me?.netease) // else there is only one source
  const first = useLyricsFirst()
  const [job, setJob] = useState<Job | null>(null)
  const stop = useRef(false)

  const load = () => api.lyricsLibrary(albumId).then(setLib, (e) => setError((e as Error).message))
  useEffect(() => {
    void load()
    return () => void (stop.current = true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [albumId])

  const songs = useMemo(() => lib?.songs ?? [], [lib])
  // until chosen by hand, the songs with no translation at all in this language
  const picked = useMemo(
    () => (selected ? songs.filter((s) => selected.has(s.id)) : songs.filter((s) => matchable(s) || (translatable(s) && !hasLang(s, lang)))),
    [songs, selected, lang],
  )
  const pickedIds = new Set(picked.map((s) => s.id))
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(pickedIds)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setSelected(next)
  }

  /** several at a time: AI work is shared among the models, and a song one of them fails on goes to another; stops when asked */
  const run = async (kind: Job['kind'], list: LibraryLyricSong[], one: (s: LibraryLyricSong, model: string) => Promise<'ok' | 'skip'>) => {
    stop.current = false
    let state: Job = { kind, done: 0, total: list.length, ok: 0, skipped: 0, failed: [], running: true }
    const update = (patch: Partial<Job>) => setJob((state = { ...state, ...patch }))
    update({})
    const matching = kind === 'match'
    await spread(list, matching ? [''] : batchLLMs(), matching ? () => 2 : llmConcurrency, {
      run: async (s, model) => update((await one(s, model)) === 'ok' ? { ok: state.ok + 1 } : { skipped: state.skipped + 1 }),
      settled: (s, e) => update({
        done: state.done + 1,
        ...(e !== undefined && { failed: [...state.failed, { title: s.title, error: (e as Error).message }] }),
      }),
      retry: (e) => {
        const code = e instanceof ApiError ? e.code : undefined
        if (code === 'llmNotConfigured') stop.current = true
        return !!code?.startsWith('llm')
      },
      stopped: () => stop.current,
    })
    setJob({ ...state, running: false })
    setSelected(undefined)
    await load()
    onChanged()
    if (state.ok && list.some((s) => s.id === usePlayer.getState().queue[usePlayer.getState().index]?.id))
      await usePlayer.getState().reloadLyrics()
  }

  const matchAll = (list: LibraryLyricSong[], overwrite: boolean) =>
    run('match', list, async (s) => {
      const { result } = await api.autoLyrics(s.id, overwrite, firstParam(first))
      if (result.status === 'error') throw new Error(result.error)
      return result.status === 'saved' ? 'ok' : 'skip'
    })
  const match = () => void matchAll(picked.filter(matchable), false)
  const rematch = async () => {
    const list = picked.filter(rematchable)
    if (await confirmDialog(t('lyrics.manager.rematchConfirm', { count: list.length }), { confirmLabel: t('lyrics.manager.rematch') })) await matchAll(list, true)
  }

  const translate = () =>
    void run('translate', picked.filter((s) => aiOpen(s, lang)), async (s, model) => {
      const payload = await api.lyrics(s.id)
      const lyrics = buildLyrics(payload, s.duration)
      if (!canTranslate(payload, lyrics, lang)) return 'skip'
      return (await translateSong(s.id, payload, lyrics, lang, model)) ? 'ok' : 'skip'
    })

  const romanize = () =>
    void run('romanize', picked.filter(romajiOpen), async (s, model) => {
      const payload = await api.lyrics(s.id)
      const lyrics = buildLyrics(payload, s.duration)
      return lyrics && (await romanizeSong(s.id, payload, lyrics, model)) ? 'ok' : 'skip'
    })

  const langs = TRANSLATION_LANGS.includes(lang) ? TRANSLATION_LANGS : [lang, ...TRANSLATION_LANGS]
  const all = songs.length > 0 && songs.every((s) => pickedIds.has(s.id))
  const busy = !!job?.running
  const close = () => {
    stop.current = true
    onClose()
  }

  return createPortal(
    <motion.div className="pick-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="scrim" onClick={busy ? undefined : close} />
      <motion.div
        className="pick-modal album-lyrics"
        role="dialog"
        aria-label={t('lyrics.album.title')}
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98, transition: { duration: 0.16 } }}
        transition={springs.pop}
      >
        <div className="pick-head">
          <div>
            <h2>{t('lyrics.album.title')}</h2>
            <div className="faint">{title}</div>
          </div>
          <span className="spacer" />
          <ModelSelect batch disabled={busy} />
          <button className="icon-btn sm" onClick={close} aria-label={t('common.actions.close')}>
            <X size={18} />
          </button>
        </div>

        {error ? (
          <div className="empty">{error}</div>
        ) : !lib ? (
          <div className="skel" style={{ height: 200 }} />
        ) : (
          <>
            <div className="lm-actions" role="toolbar" aria-label={t('lyrics.manager.batch')}>
              <button className="btn sm ghost" disabled={busy || !songs.length} onClick={() => toggle(songs.map((s) => s.id), !all)}>
                <ListChecks size={15} /> {t(all ? 'lyrics.manager.selectNone' : 'lyrics.manager.selectShown')}
              </button>
              <span className="faint">{t('lyrics.manager.selected', { count: picked.length })}</span>
              <span className="spacer" />
              {netease && (
                <Select
                  className="select"
                  aria-label={t('settings.server.lyricsFirst')}
                  value={first}
                  disabled={busy}
                  onChange={pickLyricsFirst}
                  options={lyricsFirstOptions(t)}
                />
              )}
              <button className="btn sm" disabled={busy || !picked.some(matchable)} onClick={match}>
                <Search size={15} /> {t('lyrics.manager.match')}
              </button>
              <button className="btn sm" disabled={busy || !picked.some(rematchable)} onClick={() => void rematch()}>
                <RefreshCw size={15} /> {t('lyrics.manager.rematch')}
              </button>
              <button className="btn sm" disabled={busy || !llmReady || !picked.some(romajiOpen)} onClick={romanize}>
                <Sparkles size={15} /> {t('lyrics.romaji.batch')}
              </button>
              <Select<string>
                value={lang}
                aria-label={t('lyrics.ai.target')}
                disabled={busy}
                onChange={setLang}
                options={langs.map((l) => ({ value: l, label: langName(l, locale) }))}
              />
              <button
                className="btn sm primary"
                disabled={busy || !llmReady || !picked.some((s) => aiOpen(s, lang))}
                onClick={translate}
              >
                <Sparkles size={15} /> {t('lyrics.manager.translate', { lang: langName(lang, locale) })}
              </button>
            </div>

            {llmReady === false && (
              <div className="lm-note">
                {t('lyrics.ai.notConfigured')} <Link to="/settings/server">{t('lyrics.manager.configure')}</Link>
              </div>
            )}

            {job && (
              <div className="lm-job" role="status">
                <div className="lm-job-head">
                  {job.running && <strong>{t(JOB_LABEL[job.kind])}</strong>}
                  <span className="faint">
                    {t('lyrics.manager.progress', { done: job.done, total: job.total, ok: job.ok, skipped: job.skipped, failed: job.failed.length })}
                  </span>
                  <span className="spacer" />
                  {job.running ? (
                    <button className="btn sm ghost" onClick={() => void (stop.current = true)}>
                      <Square size={13} /> {t('lyrics.manager.stop')}
                    </button>
                  ) : (
                    <button className="icon-btn sm" onClick={() => setJob(null)} aria-label={t('common.actions.close')}>
                      <X size={16} />
                    </button>
                  )}
                </div>
                <div className="lm-bar">
                  <span style={{ width: `${job.total ? (job.done / job.total) * 100 : 100}%` }} />
                </div>
                {job.failed.length > 0 && (
                  <ul className="lm-failed">
                    {job.failed.map((f, i) => (
                      <li key={i}>
                        <strong>{f.title}</strong> · {f.error}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="lm-list">
              {songs.map((s) => {
                const on = pickedIds.has(s.id)
                return (
                  <div key={s.id} className={'lm-row' + (on ? ' on' : '')}>
                    <button className="icon-btn sm" disabled={busy} aria-pressed={on} aria-label={s.title} onClick={() => toggle([s.id], !on)}>
                      {on ? <SquareCheck size={16} /> : <Square size={16} />}
                    </button>
                    <span className="lm-track faint">{s.track || ''}</span>
                    <span className="lm-title">{s.title}</span>
                    <span className="lm-chips">
                      {s.kind ? (
                        <span className="chip">{t(`player.songKind.${s.kind}`)}</span>
                      ) : s.lyrics ? (
                        <>
                          <span className="chip">
                            {s.lyrics.source === 'navidrome' ? t('lyrics.panel.sourceEmbedded') : providerLabel(s.lyrics.source, t)}
                          </span>
                          {s.lyrics.instrumental && <span className="chip">{t('lyrics.panel.instrumental')}</span>}
                          {s.lyrics.romaji && <span className="chip">{t('lyrics.panel.romaji')}</span>}
                          {s.translations?.map((tr) => (
                            <span key={translationKey(tr)} className={'chip' + (tr.lang === lang ? ' accent' : '')} title={translationName(tr, locale)}>
                              {tr.lang === UNKNOWN_LANG ? '?' : tr.lang}
                              {tr.ai && <Sparkles size={11} aria-label={t('lyrics.ai.title')} />}
                            </span>
                          ))}
                        </>
                      ) : (
                        <span className="faint lm-none">{t('lyrics.manager.noneSaved')}</span>
                      )}
                    </span>
                    {hasLang(s, lang) ? <Check size={14} className="lm-ok" aria-hidden /> : <span />}
                    <Link className="icon-btn sm" to={'/lyrics/' + encodeURIComponent(s.id)} aria-label={t('lyrics.editor.edit', { title: s.title })}>
                      <SquarePen size={15} />
                    </Link>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </motion.div>
    </motion.div>,
    document.body,
  )
}
