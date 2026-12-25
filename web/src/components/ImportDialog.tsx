import { AlertTriangle, FileMusic, FolderOpen, Import, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, importApi, type ImportAlbum, type ImportPlan } from '../api/client'
import { useT } from '../i18n'
import { chosen, sortPicked, useImport, type Picked, type Sorted } from '../lib/importMusic'
import { useLeaveGuard } from '../lib/leaveGuard'
import { springs } from '../lib/motion'
import { Switch } from '../pages/settings/parts'
import { toast } from '../store/ui'
import { confirmDialog } from './ConfirmDialog'

/** uploads at a time: small files gain from it, a disc does not suffer */
const LANES = 3

type Step =
  | { at: 'pick' }
  | { at: 'reading'; done: number; total: number; part: number }
  | { at: 'unpacking' }
  | { at: 'plan'; plan: ImportPlan; left: Sorted }
  | { at: 'copying'; part: number }

/**
 * Importing albums: the files go to the server, which says what albums they
 * are and where they would go, and then puts the chosen ones there. Nothing
 * reaches the music folder before that.
 */
export function ImportDialog({ dropped, onClose }: { dropped?: Promise<Picked[]>; onClose: () => void }) {
  const t = useT()
  const [step, setStep] = useState<Step>({ at: 'pick' })
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const id = useRef<string>(undefined)
  const stop = useRef(new AbortController())
  const drop = () => {
    stop.current.abort()
    if (id.current) void importApi.cancel(id.current).catch(() => {})
    id.current = undefined
  }

  const read = async (picked: Picked[]) => {
    const left = sortPicked(picked)
    if (!left.take.length) {
      for (const name of left.archives) toast(t('library.import.archive', { name }), 'error')
      if (!left.archives.length) toast(t('library.import.empty'), 'error')
      return
    }
    const { signal } = (stop.current = new AbortController())
    const total = left.take.length
    const bytes = left.take.reduce((n, f) => n + f.file.size, 0) || 1
    let done = 0
    let sent = 0
    const show = () => !signal.aborted && setStep({ at: 'reading', done, total, part: sent / bytes })
    show()
    try {
      const session = (await importApi.start()).id
      if (signal.aborted) return void importApi.cancel(session).catch(() => {})
      id.current = session
      const queue = [...left.take]
      const lane = async () => {
        for (let f = queue.shift(); f && !signal.aborted; f = queue.shift()) {
          let own = 0
          await importApi.upload(session, f.path, f.file, signal, (n) => {
            sent += n - own
            own = n
            show()
          })
          done++
          show()
        }
      }
      await Promise.all(Array.from({ length: LANES }, lane))
      if (signal.aborted) return
      setStep({ at: 'unpacking' })
      const plan = await importApi.plan(session, signal)
      setStep({ at: 'plan', plan, left })
    } catch (e) {
      if (signal.aborted) return
      toast((e as Error).message, 'error')
      drop()
      setStep({ at: 'pick' })
    }
  }

  const start = useRef(read)
  useEffect(() => void (start.current = read))
  useEffect(() => {
    let alive = true
    dropped?.then(
      (p) => alive && void start.current(p),
      () => {},
    )
    return () => void (alive = false)
  }, [dropped])
  // gone from the page, e.g. logged out: the files on the server are of no use
  useEffect(() => () => drop(), [])

  const copying = step.at === 'copying'
  const something = step.at !== 'pick' && !(step.at === 'plan' && !step.plan.albums.length)
  const mayLeave = async () => {
    if (copying) return false
    if (!something) return true
    return confirmDialog(t('library.import.leave'), { confirmLabel: t('library.import.leaveConfirm'), danger: true })
  }
  useLeaveGuard(something, mayLeave)
  const close = async () => {
    if (!(await mayLeave())) return
    drop()
    onClose()
  }

  const apply = async (tidy: boolean, albums: string[]) => {
    const before = step
    setStep({ at: 'copying', part: 0 })
    try {
      const r = await importApi.apply(id.current!, { tidy, albums }, (part) => setStep({ at: 'copying', part }))
      id.current = undefined
      if (r.errors.length) toast([t('library.import.failed', { count: r.errors.length }), r.errors[0].error].join('\n'), 'error')
      if (r.albums) {
        toast(t('library.import.done', { count: r.albums }), 'success')
        useImport.setState((s) => ({ came: s.came + 1 }))
      }
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
      const gone = e instanceof ApiError && e.code === 'importGone'
      if (gone) id.current = undefined
      setStep(gone ? { at: 'pick' } : before)
    }
  }

  return (
    <motion.div className={'pick-wrap' + (step.at === 'pick' ? ' import-pick' : '')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="scrim" onClick={() => void close()} />
      <motion.div
        className="pick-modal import"
        role="dialog"
        aria-label={t('library.import.title')}
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98, transition: { duration: 0.16 } }}
        transition={springs.pop}
        onKeyDown={(e) => e.key === 'Escape' && void close()}
      >
        <div className="pick-head">
          <h2>{t('library.import.title')}</h2>
          <span className="spacer" />
          <button className="icon-btn sm" autoFocus onClick={() => void close()} disabled={copying} aria-label={t('common.actions.close')}>
            <X size={18} />
          </button>
        </div>

        {step.at === 'pick' && (
          <div className="import-start">
            <Import size={34} strokeWidth={1.6} />
            <p>{t('library.import.intro')}</p>
            <div>
              <button className="btn" onClick={() => files.current?.click()}>
                <FileMusic size={16} /> {t('library.import.pickFiles')}
              </button>
              <button className="btn" onClick={() => folder.current?.click()}>
                <FolderOpen size={16} /> {t('library.import.pickFolder')}
              </button>
            </div>
          </div>
        )}
        {step.at === 'reading' && (
          <Working text={t('library.import.reading', { done: step.done, total: step.total })} part={step.part} />
        )}
        {step.at === 'unpacking' && <Working text={t('library.import.unpacking')} />}
        {copying && <Working text={t('library.import.copying')} part={step.part} />}
        {step.at === 'plan' && <Plan plan={step.plan} left={step.left} onCancel={() => void close()} onApply={(tidy, albums) => void apply(tidy, albums)} />}

        <input
          ref={files}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            void read(chosen(e.target.files!))
            e.target.value = ''
          }}
        />
        <input
          ref={folder}
          type="file"
          webkitdirectory=""
          hidden
          onChange={(e) => {
            void read(chosen(e.target.files!))
            e.target.value = ''
          }}
        />
      </motion.div>
    </motion.div>
  )
}

function Working({ text, part }: { text: string; part?: number }) {
  return (
    <div className="import-work" role="status">
      <div>
        <span className="spinner" /> {text}
      </div>
      {part !== undefined && (
        <div className="import-bar">
          <span style={{ transform: `scaleX(${Math.min(1, part)})` }} />
        </div>
      )}
    </div>
  )
}

function Plan({ plan, left, onCancel, onApply }: { plan: ImportPlan; left: Sorted; onCancel: () => void; onApply: (tidy: boolean, albums: string[]) => void }) {
  const t = useT()
  const [tidy, setTidy] = useState(true)
  /** what the user ticked or unticked; the rest follows from the plan */
  const [picks, setPicks] = useState<Record<string, boolean>>({})
  const how = tidy ? 'tidy' : 'plain'
  const allThere = (a: ImportAlbum) => a.there[how] === a.files
  // An album that is in the library already comes in twice only when asked to,
  // but one that is there in part was cut short and goes on.
  const on = (a: ImportAlbum) => !allThere(a) && (picks[a.key] ?? (!a.known || a.there[how] > 0))
  const albums = plan.albums.filter(on)
  const ignored = plan.ignored + left.ignored
  const problems = [...left.archives.map((name) => ({ name, code: 'archive' as const })), ...plan.problems]

  return (
    <div className="import-plan">
      {problems.length > 0 && (
        <div className="import-note">
          <AlertTriangle size={16} />
          <div>
            {problems.map((p, i) => (
              <div key={i}>{t(`library.import.${p.code}`, { name: p.name })}</div>
            ))}
          </div>
        </div>
      )}
      {plan.albums.length === 0 ? (
        <div className="empty">{t('library.import.empty')}</div>
      ) : (
        <>
          <div className="import-tidy">
            <div>
              {t('library.import.tidy')}
              <span className="faint">{t('library.import.tidyHint')}</span>
            </div>
            <Switch label={t('library.import.tidy')} on={tidy} onChange={setTidy} />
          </div>
          <h3>{t('library.import.found', { count: plan.albums.length })}</h3>
          <ul>
            {plan.albums.map((a) => {
              const there = a.there[how]
              return (
                <li key={a.key}>
                  <label>
                    <input type="checkbox" checked={on(a)} disabled={allThere(a)} onChange={(e) => setPicks({ ...picks, [a.key]: e.target.checked })} />
                    <div>
                      <div className="import-album">
                        <b>{a.title}</b>
                        <span>{[a.artist, a.year || '', t('library.import.songs', { count: a.songs })].filter(Boolean).join(' · ')}</span>
                      </div>
                      <div className="import-folder" title={t('library.import.folder')}>
                        <FolderOpen size={13} /> {a.folder[how]}
                      </div>
                      {allThere(a) ? (
                        <div className="import-hint">{t('library.import.there')}</div>
                      ) : there > 0 ? (
                        <div className="import-hint">{t('library.import.partly', { count: there })}</div>
                      ) : (
                        a.known && <div className="import-hint">{t('library.import.known')}</div>
                      )}
                      {a.liner && <div className="import-hint">{t('library.import.liner')}</div>}
                      {a.untagged && <div className="import-hint">{t('library.import.untagged')}</div>}
                    </div>
                  </label>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <div className="import-actions">
        <span className="faint">{ignored > 0 && t('library.import.ignored', { count: ignored })}</span>
        <button className="btn ghost" onClick={onCancel}>
          {t('common.actions.cancel')}
        </button>
        {plan.albums.length > 0 && (
          <button
            className="btn primary"
            disabled={!albums.length}
            onClick={() =>
              onApply(
                tidy,
                albums.map((a) => a.key),
              )
            }
          >
            {t('library.import.start', { count: albums.length })}
          </button>
        )}
      </div>
    </div>
  )
}
