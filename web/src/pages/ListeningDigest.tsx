import { Check, ClipboardCopy, Play, Sparkles, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, sized, type Digest, type DigestList } from '../api/client'
import { playAlbum } from '../components/AlbumCard'
import { confirmDialog } from '../components/ConfirmDialog'
import { Cover } from '../components/Cover'
import { Disclosure } from '../components/Disclosure'
import { Select } from '../components/Select'
import { useI18n } from '../i18n'
import { promptLanguageName } from '../lyrics/ai'
import { currentLLM, llmHost, useLLMs, useLoadLLMs } from '../lyrics/models'
import { toast, useUI } from '../store/ui'
import { ModelSelect } from './lyrics/ModelSelect'

const POLL_MS = 1000
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone

// The server writes and saves a digest on its own: after leaving the page and
// coming back, it is still waited for.
let pending: { period: string; job: string } | undefined

/** the period shown first: the latest one that is over, a month before its year */
const firstPeriod = (l: DigestList) => (l.periods.find((p) => !p.partial) ?? l.periods[0])?.period ?? l.digests[0]?.period

/** A month or a year of listening, told by AI. Nothing is sent before the button is pressed. */
export function ListeningDigest() {
  const { t, locale } = useI18n()
  const [list, setList] = useState<DigestList>()
  const [picked, setPicked] = useState<string>()
  const [busy, setBusy] = useState<string | undefined>(pending?.period)
  const [error, setError] = useState('')
  const [manual, setManual] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [reply, setReply] = useState('')
  const canEdit = useUI((s) => !!s.me?.canEdit)
  const llms = useLLMs()
  useLoadLLMs()

  const left = useRef(new AbortController())
  const load = useCallback(async () => {
    const l = await api.digests(tz(), left.current.signal)
    setList(l)
    return l
  }, [])

  const fail = useCallback((e: unknown) => {
    if (left.current.signal.aborted) return
    setError(e instanceof ApiError && e.code === 'llmRefused' ? t('stats.digest.refused') : (e as Error).message)
  }, [t])

  /** waits for the digest the server is writing */
  const follow = useCallback(async () => {
    const { signal } = left.current
    const mine = pending
    if (!mine) return
    setBusy(mine.period)
    try {
      while (!(await api.llmJob(mine.job, signal)).lines) {
        await new Promise((ok) => setTimeout(ok, POLL_MS))
        signal.throwIfAborted()
      }
      pending = undefined
      await load()
    } catch (e) {
      if (signal.aborted) return
      pending = undefined
      fail(e)
    }
    setBusy(undefined)
  }, [load, fail])

  useEffect(() => {
    left.current = new AbortController()
    // without it the page has everything else
    load().catch(() => {})
    void follow()
    return () => left.current.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const names = useMemo(() => {
    const month = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' })
    const year = new Intl.DateTimeFormat(locale, { year: 'numeric' })
    return (p: string) => (p.length > 4 ? month : year).format(new Date(Number(p.slice(0, 4)), p.length > 4 ? Number(p.slice(5)) - 1 : 0, 1))
  }, [locale])

  const period = picked ?? (list && firstPeriod(list))
  if (!list || !period) return null

  const digest = list.digests.find((d) => d.period === period)
  const enough = list.periods.some((p) => p.period === period)
  const periods = [...new Set([...list.periods.map((p) => p.period), ...list.digests.map((d) => d.period)])].sort().reverse()
  const partial = (p: string) => list.periods.some((x) => x.period === p && x.partial)
  const model = canEdit && llms.llm?.ready ? llms.llm.models.find((m) => m.id === currentLLM(llms)) : undefined
  const ask = { period, tz: tz(), lang: locale, languageName: promptLanguageName(locale) }

  const choose = (p: string) => {
    setPicked(p)
    setError('')
    setPrompt('')
    setReply('')
  }
  const replaceOK = async () => !digest || confirmDialog(t('stats.digest.replace'), { confirmLabel: t('stats.digest.rewrite') })

  const write = async () => {
    if (!(await replaceOK())) return
    setError('')
    setBusy(period)
    try {
      const { job } = await api.writeDigest({ ...ask, model: model?.id })
      if (job) pending = { period, job }
    } catch (e) {
      setBusy(undefined)
      return fail(e)
    }
    await follow()
  }
  const copyPrompt = async () => {
    setError('')
    let p: string
    try {
      p = (await api.writeDigest({ ...ask, promptOnly: true })).prompt ?? ''
    } catch (e) {
      return fail(e)
    }
    setPrompt(p)
    try {
      await navigator.clipboard.writeText(p)
      toast(t('lyrics.ai.copied'), 'success')
    } catch {
      /* no clipboard (a plain-HTTP LAN address): the prompt is shown to copy */
    }
  }
  const saveReply = async () => {
    if (!(await replaceOK())) return
    setError('')
    setBusy(period)
    try {
      await api.writeDigest({ ...ask, reply })
      await load()
      setManual(false)
      setPrompt('')
      setReply('')
    } catch (e) {
      fail(e)
    }
    setBusy(undefined)
  }
  const remove = async () => {
    if (!(await confirmDialog(t('stats.digest.confirmRemove'), { confirmLabel: t('stats.digest.remove') }))) return
    setError('')
    try {
      await api.deleteDigest(period)
      await load()
    } catch (e) {
      fail(e)
    }
  }

  return (
    // closed, but for coming back to one that is being written
    <Disclosure className="st-card st-digest" summary={t('stats.digest.title')} defaultOpen={!!pending}>
      <div className="st-digest-head">
        <Select<string>
          value={period}
          aria-label={t('stats.digest.period')}
          disabled={!!busy}
          onChange={choose}
          options={periods.map((p) => {
            const text = partial(p) ? `${names(p)} · ${t('stats.digest.soFar')}` : names(p)
            return { value: p, text, label: text }
          })}
        />
      </div>

      {digest ? <DigestText digest={digest} /> : <p className="st-digest-intro">{t('stats.digest.intro')}</p>}

      {enough && (
        <div className="st-digest-tools">
          {model && (
            <>
              <button className={'btn sm' + (digest ? '' : ' primary')} disabled={!!busy} onClick={() => void write()}>
                {busy ? <span className="spinner" /> : <Sparkles size={14} />} {busy ? t('stats.digest.writing') : digest ? t('stats.digest.rewrite') : t('stats.digest.write')}
              </button>
              <ModelSelect disabled={!!busy} />
            </>
          )}
          <button className="btn sm ghost" aria-expanded={manual} disabled={!!busy} onClick={() => setManual(!manual)}>
            {t('lyrics.ai.manual')}
          </button>
          {digest && (
            <button className="btn sm ghost" disabled={!!busy} onClick={() => void remove()}>
              <Trash2 size={14} /> {t('stats.digest.remove')}
            </button>
          )}
          {model && <span className="st-digest-note">{t('stats.digest.sends', { model: `${model.model} (${llmHost(model)})` })}</span>}
        </div>
      )}
      {!enough && digest && (
        <div className="st-digest-tools">
          <button className="btn sm ghost" onClick={() => void remove()}>
            <Trash2 size={14} /> {t('stats.digest.remove')}
          </button>
        </div>
      )}

      {manual && enough && (
        <div className="st-digest-manual">
          <div className="st-digest-note">{t('stats.digest.paste')}</div>
          <button className="btn sm" disabled={!!busy} onClick={() => void copyPrompt()}>
            <ClipboardCopy size={14} /> {t('lyrics.ai.copy')}
          </button>
          {prompt && <textarea className="textarea" readOnly rows={4} aria-label={t('lyrics.ai.fallback')} value={prompt} onFocus={(e) => e.target.select()} />}
          <textarea className="textarea" rows={5} aria-label={t('stats.digest.paste')} value={reply} spellCheck={false} onChange={(e) => setReply(e.target.value)} />
          <button className="btn sm primary" disabled={!reply.trim() || !!busy} onClick={() => void saveReply()}>
            <Check size={14} /> {t('common.actions.save')}
          </button>
        </div>
      )}
      {error && (
        <div className="set-error" role="alert">
          {error}
        </div>
      )}
    </Disclosure>
  )
}

function DigestText({ digest }: { digest: Digest }) {
  const { t, locale } = useI18n()
  const date = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(digest.createdAt))
  return (
    <>
      <div className="st-digest-text">
        {digest.text.split('\n\n').map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      {digest.picks.length > 0 && (
        <div className="st-digest-picks">
          {digest.picks.map(({ album, gone, reason }, i) => (
            <div key={i} className="st-digest-pick">
              <Cover src={sized(album.coverUrl, 300)} className="st-digest-cover" fallback={album.name.slice(0, 1)} />
              <div className="st-digest-why">
                {gone ? <span className="st-digest-album">{album.name}</span> : <Link className="st-digest-album" to={`/album/${album.id}`}>{album.name}</Link>}
                <span className="st-rank-sub">{gone ? t('stats.top.gone') : album.artist}</span>
                <span>{reason}</span>
              </div>
              {!gone && (
                <button className="btn sm" aria-label={t('stats.dusty.play')} title={t('stats.dusty.play')} onClick={() => void playAlbum(album.id, { source: 'stats' })}>
                  <Play size={14} fill="currentColor" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="st-digest-by">
        {[t('stats.digest.by'), digest.model, date, digest.partial && t('stats.digest.partial')].filter(Boolean).join(' · ')}
      </div>
    </>
  )
}
