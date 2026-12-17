import { Check, ListChecks, Search, Sparkles, Square, SquareCheck, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, type LibraryLyricSong, type LyricsLibrary } from '../../api/client'
import { Select } from '../../components/Select'
import { useI18n } from '../../i18n'
import { buildLyrics } from '../../lyrics/load'
import { canTranslate } from '../../lyrics/ai'
import { COMMON_LANGS, langName, UNKNOWN_LANG } from '../../lyrics/langs'
import { translateSong } from '../../lyrics/translate'
import { providerLabel } from '../../components/LyricsPanel'
import './lyrics.css'

type Filter = 'all' | 'none' | 'has' | 'missingLang' | 'unknownLang' | 'ai' | 'marked'

interface Job {
  kind: 'match' | 'translate'
  done: number
  total: number
  ok: number
  skipped: number
  failed: { title: string; error: string }[]
  running: boolean
}

const hasLang = (s: LibraryLyricSong, lang: string) => !!s.translations?.some((tr) => tr.lang === lang)
const translatable = (s: LibraryLyricSong) => !s.kind && !s.lyrics?.instrumental

const filters: Record<Filter, (s: LibraryLyricSong, lang: string) => boolean> = {
  all: () => true,
  none: (s) => !s.lyrics && !s.kind,
  has: (s) => !!s.lyrics,
  missingLang: (s, lang) => !!s.lyrics && translatable(s) && !hasLang(s, lang),
  unknownLang: (s) => hasLang(s, UNKNOWN_LANG),
  ai: (s) => !!s.translations?.some((tr) => tr.ai),
  marked: (s) => !!s.kind,
}

/** Every song's lyrics at a glance, and work on many at once: matching and AI translation. */
export default function LyricsManagerPage() {
  const { t, locale } = useI18n()
  const [lib, setLib] = useState<LyricsLibrary>()
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [lang, setLang] = useState<string>(locale)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [llmReady, setLlmReady] = useState<boolean>()
  const [job, setJob] = useState<Job | null>(null)
  const stop = useRef(false)

  const load = () => api.lyricsLibrary().then(setLib, (e) => setError((e as Error).message))
  useEffect(() => {
    void load()
    api.settings().then((s) => setLlmReady(s.llm.ready), () => setLlmReady(false))
    return () => void (stop.current = true)
  }, [])

  const albums = useMemo(() => new Map(lib?.albums.map((a) => [a.id, a]) ?? []), [lib])
  const shown = useMemo(() => {
    if (!lib) return []
    const q = query.trim().toLowerCase()
    return lib.songs.filter((s) => {
      if (!filters[filter](s, lang)) return false
      if (!q) return true
      const a = albums.get(s.albumId)
      return [s.title, s.artist, a?.name, a?.artist].some((x) => x?.toLowerCase().includes(q))
    })
  }, [lib, albums, query, filter, lang])
  const groups = useMemo(() => {
    const out = new Map<string, LibraryLyricSong[]>()
    for (const s of shown) out.set(s.albumId, [...(out.get(s.albumId) ?? []), s])
    return [...out].sort(([a], [b]) => (albums.get(a)?.name ?? '').localeCompare(albums.get(b)?.name ?? ''))
  }, [shown, albums])
  const counts = useMemo(() => {
    const songs = lib?.songs ?? []
    return {
      total: songs.length,
      lyrics: songs.filter((s) => s.lyrics).length,
      lang: songs.filter((s) => hasLang(s, lang)).length,
    }
  }, [lib, lang])

  const picked = (lib?.songs ?? []).filter((s) => selected.has(s.id))
  const toggle = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })

  /** two at a time, like the server's own limit; stops when asked */
  const run = async (kind: Job['kind'], songs: LibraryLyricSong[], one: (s: LibraryLyricSong) => Promise<'ok' | 'skip'>) => {
    stop.current = false
    let state: Job = { kind, done: 0, total: songs.length, ok: 0, skipped: 0, failed: [], running: true }
    setJob(state)
    const queue = [...songs]
    const worker = async () => {
      for (let s = queue.shift(); s && !stop.current; s = queue.shift()) {
        const song = s
        let patch: Partial<Job>
        try {
          patch = (await one(song)) === 'ok' ? { ok: state.ok + 1 } : { skipped: state.skipped + 1 }
        } catch (e) {
          if (e instanceof ApiError && e.code === 'llmNotConfigured') stop.current = true
          patch = { failed: [...state.failed, { title: song.title, error: (e as Error).message }] }
        }
        state = { ...state, ...patch, done: state.done + 1 }
        setJob(state)
      }
    }
    await Promise.all([worker(), worker()])
    setJob({ ...state, running: false })
    setSelected(new Set())
    await load()
  }

  const match = () =>
    void run('match', picked.filter((s) => !s.lyrics && !s.kind), async (s) =>
      (await api.autoLyrics(s.id)).result.status === 'saved' ? 'ok' : 'skip')

  const translate = () =>
    void run('translate', picked.filter((s) => translatable(s) && !hasLang(s, lang)), async (s) => {
      const payload = await api.lyrics(s.id)
      const lyrics = buildLyrics(payload, s.duration)
      if (!canTranslate(payload, lyrics, lang)) return 'skip'
      return (await translateSong(s.id, payload, lyrics, lang)) ? 'ok' : 'skip'
    })

  if (error) return <div className="page"><div className="empty">{error}</div></div>
  const langs = COMMON_LANGS.includes(lang) ? COMMON_LANGS : [lang, ...COMMON_LANGS]
  const allShown = shown.length > 0 && shown.every((s) => selected.has(s.id))
  const busy = !!job?.running

  return (
    <div className="page lyrics-manager">
      <div className="page-head">
        <div>
          <div className="page-sub">{t('lyrics.manager.kicker')}</div>
          <h1 className="page-title">{t('lyrics.manager.title')}</h1>
        </div>
        <span className="spacer" />
        {lib && (
          <div className="lm-stats faint">
            {t('lyrics.manager.stats', { lyrics: counts.lyrics, total: counts.total, translated: counts.lang, lang: langName(lang, locale) })}
          </div>
        )}
      </div>

      <div className="lm-toolbar">
        <label className="lm-search">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('lyrics.manager.search')} aria-label={t('lyrics.manager.search')} />
        </label>
        <Select<Filter>
          value={filter}
          aria-label={t('lyrics.manager.filter')}
          onChange={setFilter}
          options={(['all', 'none', 'has', 'missingLang', 'unknownLang', 'ai', 'marked'] as const).map((f) => ({
            value: f,
            label: t(`lyrics.manager.filters.${f}`, { lang: langName(lang, locale) }),
          }))}
        />
        <Select<string>
          value={lang}
          aria-label={t('lyrics.manager.language')}
          onChange={setLang}
          options={langs.map((l) => ({ value: l, label: langName(l, locale) }))}
        />
      </div>

      {llmReady === false && (
        <div className="lm-note">
          {t('lyrics.ai.notConfigured')} <Link to="/settings/server">{t('lyrics.manager.configure')}</Link>
        </div>
      )}

      <div className="lm-actions" role="toolbar" aria-label={t('lyrics.manager.batch')}>
        <button className="btn sm ghost" disabled={busy || !shown.length} onClick={() => toggle(shown.map((s) => s.id), !allShown)}>
          <ListChecks size={15} /> {t(allShown ? 'lyrics.manager.selectNone' : 'lyrics.manager.selectShown')}
        </button>
        <span className="faint">{t('lyrics.manager.selected', { count: picked.length })}</span>
        <span className="spacer" />
        <button className="btn sm" disabled={busy || !picked.some((s) => !s.lyrics && !s.kind)} onClick={match}>
          <Search size={15} /> {t('lyrics.manager.match')}
        </button>
        <button className="btn sm primary" disabled={busy || !llmReady || !picked.some((s) => translatable(s) && !hasLang(s, lang))} onClick={translate}>
          <Sparkles size={15} /> {t('lyrics.manager.translate', { lang: langName(lang, locale) })}
        </button>
      </div>

      {job && (
        <div className="lm-job" role="status">
          <div className="lm-job-head">
            <strong>{t(job.kind === 'match' ? 'lyrics.manager.matching' : 'lyrics.manager.translating')}</strong>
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
          <div className="lm-bar"><span style={{ width: `${job.total ? (job.done / job.total) * 100 : 100}%` }} /></div>
          {job.failed.length > 0 && (
            <ul className="lm-failed">
              {job.failed.map((f, i) => <li key={i}><strong>{f.title}</strong> · {f.error}</li>)}
            </ul>
          )}
        </div>
      )}

      {!lib ? (
        <div className="skel" style={{ height: 240 }} />
      ) : !groups.length ? (
        <div className="empty">{t('lyrics.manager.empty')}</div>
      ) : (
        <div className="lm-list">
          {groups.map(([albumId, songs]) => {
            const album = albums.get(albumId)
            const all = songs.every((s) => selected.has(s.id))
            return (
              <section key={albumId} className="lm-album">
                <header>
                  <button className="icon-btn sm" disabled={busy} aria-pressed={all} aria-label={album?.name}
                    onClick={() => toggle(songs.map((s) => s.id), !all)}>
                    {all ? <SquareCheck size={17} /> : <Square size={17} />}
                  </button>
                  <Link to={'/album/' + encodeURIComponent(albumId)} className="lm-album-name">{album?.name ?? albumId}</Link>
                  <span className="faint">{album?.artist}</span>
                </header>
                {songs.map((s) => (
                  <div key={s.id} className={'lm-row' + (selected.has(s.id) ? ' on' : '')}>
                    <button className="icon-btn sm" disabled={busy} aria-pressed={selected.has(s.id)} aria-label={s.title}
                      onClick={() => toggle([s.id], !selected.has(s.id))}>
                      {selected.has(s.id) ? <SquareCheck size={16} /> : <Square size={16} />}
                    </button>
                    <span className="lm-track faint">{s.track || ''}</span>
                    <Link className="lm-title" to={'/lyrics/' + encodeURIComponent(s.id)}>
                      {s.title}
                      {album && s.artist !== album.artist && <span className="faint"> · {s.artist}</span>}
                    </Link>
                    <span className="lm-chips">
                      {s.kind ? (
                        <span className="chip">{t(`player.songKind.${s.kind}`)}</span>
                      ) : s.lyrics ? (
                        <>
                          <span className="chip">{s.lyrics.source === 'navidrome' ? t('lyrics.panel.sourceEmbedded') : providerLabel(s.lyrics.source, t)}</span>
                          {s.lyrics.instrumental && <span className="chip">{t('lyrics.panel.instrumental')}</span>}
                          {s.lyrics.romaji && <span className="chip">{t('lyrics.panel.romaji')}</span>}
                          {s.translations?.map((tr) => (
                            <span key={tr.lang} className={'chip' + (tr.lang === lang ? ' accent' : '')} title={langName(tr.lang, locale)}>
                              {tr.lang === UNKNOWN_LANG ? '?' : tr.lang}
                              {tr.ai && <Sparkles size={11} aria-label={t('lyrics.ai.title')} />}
                            </span>
                          ))}
                        </>
                      ) : (
                        <span className="faint lm-none">{t('lyrics.manager.noneSaved')}</span>
                      )}
                    </span>
                    {s.lyrics && hasLang(s, lang) && <Check size={14} className="lm-ok" aria-hidden />}
                  </div>
                ))}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
