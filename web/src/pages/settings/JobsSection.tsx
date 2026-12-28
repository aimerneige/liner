import { HardDriveDownload, Images, ListChecks, Search, Square } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api, type LyricsSource, type ScanArchiveJob, type ServerSettings } from '../../api/client'
import { ErrorDetail } from '../../components/ErrorDetail'
import { Select } from '../../components/Select'
import { serverErrorMessage, useI18n, useT } from '../../i18n'
import { formatBytes, useScanArchive } from '../../lib/useScanArchive'
import { firstParam, lyricsFirstOptions } from '../../lyrics/first'
import { toast } from '../../store/ui'
import { Group, Row } from './parts'
import { useServerSettings } from './serverSettings'

/** What the server does for the whole library, slowly and in the background: all of it is started, watched and stopped here. */
export function JobsSection() {
  const t = useT()
  const { settings, pending } = useServerSettings()
  if (!settings) return pending
  const musicbrainz = settings.musicbrainz.value ? undefined : t('common.errors.releaseLookupOff')
  const fanart = settings.fanart.project || settings.fanart.personal ? undefined : t('common.errors.fanartOff')
  const archive = settings.scanArchive.value ? undefined : t('common.errors.scanArchiveOff')
  return (
    <>
      <p className="set-note set-export-intro">{t('settings.jobs.intro')}</p>
      <Group title="MusicBrainz">
        <ReleaseScan off={musicbrainz} />
      </Group>
      <Group title="Fanart.tv">
        <FanartScan off={musicbrainz ?? fanart} />
      </Group>
      <Group title="Cover Art Archive">
        <LibraryArchive off={musicbrainz ?? archive} />
      </Group>
      <Group title={t('settings.lyrics.title')}>
        <LyricsScan settings={settings} />
      </Group>
    </>
  )
}

/** Leads here from the pages the jobs work for. */
export function JobsLink({ children }: { children: ReactNode }) {
  const t = useT()
  return (
    <Group>
      <Row label={children}>
        <Link className="btn" to="/settings/jobs">
          <ListChecks size={15} /> {t('settings.jobs.title')}
        </Link>
      </Row>
    </Group>
  )
}

interface Job {
  running: boolean
  stopped?: boolean
  error?: string
  lastFailure?: string
  done: number
  startedAt: string
  finishedAt?: string
}

function JobRow({ label, hint, icon, startLabel, option, off, ready, job, total, progress, start, stop }: {
  label: string
  hint: ReactNode
  icon: ReactNode
  startLabel: string
  /** what to choose before it starts */
  option?: ReactNode
  /** why it cannot be started */
  off?: string
  /** whether a job runs is known */
  ready: boolean
  /** the one running, or the last one if it is to be summed up */
  job?: Job | null
  /** what job.done goes up to */
  total?: number
  progress: string
  start: () => Promise<void>
  stop: () => Promise<void>
}) {
  const t = useT()
  const { locale } = useI18n()
  const time = (s: string) => new Date(s).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Row stacked label={label} hint={hint}>
      {option && <div className="set-job-option">{option}</div>}
      <div className="set-inline">
        {job?.running ? (
          <>
            <span role="status">
              <span className="spinner" /> {progress}
            </span>
            <button className="btn" disabled={busy} onClick={() => void run(stop)}>
              <Square size={14} /> {t('packaging.release.keepStop')}
            </button>
          </>
        ) : off ? (
          <small role="note">
            {off}
            <Link className="set-link" to="/settings/online">
              {t('settings.online.title')}
            </Link>
          </small>
        ) : (
          <button className="btn" disabled={busy || !ready} onClick={() => void run(start)}>
            {busy ? <span className="spinner" /> : icon} {startLabel}
          </button>
        )}
      </div>
      {job?.running && (
        <>
          {!!total && (
            <div className="set-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={job.done}>
              <span style={{ width: `${Math.min(100, (job.done / total) * 100)}%` }} />
            </div>
          )}
          <small>{t('settings.jobs.started', { time: time(job.startedAt) })}</small>
        </>
      )}
      {job && !job.running && (
        <>
          <small>
            {[t(job.stopped || job.error ? 'settings.server.archiveStopped' : 'settings.server.archiveDone'), progress, serverErrorMessage(job.error)]
              .filter(Boolean)
              .join(' ')}
          </small>
          {job.finishedAt && (
            <small>
              {t('settings.jobs.started', { time: time(job.startedAt) })} · {t('settings.jobs.finished', { time: time(job.finishedAt) })}
            </small>
          )}
          <ErrorDetail text={job.lastFailure} />
        </>
      )}
    </Row>
  )
}

/** The job load() tells of, asked for again while it runs; undefined until known. */
function useJob<T extends Job>(load: () => Promise<T | null>) {
  const [job, setJob] = useState<T | null>()
  const refresh = useCallback(() => load().then(setJob, () => {}), [load])
  useEffect(() => void refresh(), [refresh])
  const running = !!job?.running
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => void refresh(), 2000)
    return () => window.clearInterval(id)
  }, [running, refresh])
  return { job, setJob, refresh }
}

/** Looks every album up in MusicBrainz, for the answers to be there when one is linked. */
function ReleaseScan({ off }: { off?: string }) {
  const t = useT()
  const { job, setJob, refresh } = useJob(api.releaseScan)
  return (
    <JobRow
      label={t('settings.releases.scan')}
      hint={t('settings.releases.scanHint')}
      icon={<Search size={15} />}
      startLabel={t('settings.releases.scanStart')}
      ready={job !== undefined}
      job={job}
      off={off}
      total={job?.albums}
      progress={job ? t('settings.releases.scanProgress', { done: job.done, total: job.albums, found: job.found, failed: job.failed }) : ''}
      start={() => api.startReleaseScan().then(setJob)}
      stop={() => api.stopReleaseScan().then(setJob).then(refresh)}
    />
  )
}

/** Asks Fanart.tv about every linked album; the list under Releases then marks those with artwork. */
function FanartScan({ off }: { off?: string }) {
  const t = useT()
  const { job, setJob, refresh } = useJob(api.fanartScan)
  return (
    <JobRow
      label={t('settings.releases.fanartScan')}
      hint={
        <>
          {t('settings.releases.fanartScanHint')}
          <Link className="set-link" to="/settings/releases">
            {t('settings.releases.title')}
          </Link>
        </>
      }
      icon={<Images size={15} />}
      startLabel={t('settings.releases.scanStart')}
      ready={job !== undefined}
      job={job}
      off={off}
      total={job?.albums}
      progress={job ? t('settings.releases.scanProgress', { done: job.done, total: job.albums, found: job.found, failed: job.failed }) : ''}
      start={() => api.startFanartScan().then(setJob)}
      stop={() => api.stopFanartScan().then(setJob).then(refresh)}
    />
  )
}

/** Finds lyrics for all songs without any. */
function LyricsScan({ settings }: { settings: ServerSettings }) {
  const t = useT()
  // for this job only: the setting stays as it is
  const [picked, setPicked] = useState<LyricsSource | ''>(settings.lyricsFirst)
  const { job, setJob, refresh } = useJob(api.lyricsScan)
  return (
    <JobRow
      label={t('settings.server.lyricsScan')}
      hint={t('settings.server.lyricsScanHint')}
      icon={<Search size={15} />}
      startLabel={t('settings.releases.scanStart')}
      ready={job !== undefined}
      job={job}
      option={
        settings.netease.value && (
          <>
            <span>{t('settings.server.lyricsFirst')}</span>
            <Select
              className="select"
              aria-label={t('settings.server.lyricsFirst')}
              value={job?.running ? job.first : picked}
              disabled={job === undefined || !!job?.running}
              onChange={setPicked}
              options={lyricsFirstOptions(t)}
            />
          </>
        )
      }
      total={job?.songs}
      progress={job ? t('settings.server.lyricsScanProgress', { done: job.done, total: job.songs, saved: job.saved, failed: job.failed }) : ''}
      start={() => api.startLyricsScan(firstParam(picked)).then(setJob)}
      stop={() => api.stopLyricsScan().then(setJob).then(refresh)}
    />
  )
}

/** Keeps the scans of every linked release on the server, one request every 20 seconds or so. */
function LibraryArchive({ off }: { off?: string }) {
  const t = useT()
  const { status, refresh, setJob } = useScanArchive(true)
  const job = status?.job
  const kept = status?.kept
  const library = job?.scope === 'library'
  const act = (action: () => Promise<ScanArchiveJob | null>) => () => action().then(setJob).finally(refresh)
  return (
    <JobRow
      label={t('settings.server.archiveLibrary')}
      hint={
        <>
          {t('settings.server.archiveLibraryHint')}{' '}
          {kept && t('settings.server.archiveKept', { releases: kept.releases, scans: kept.scans, size: kept.bytes ? formatBytes(kept.bytes) : '0 KB' })}
        </>
      }
      icon={<HardDriveDownload size={15} />}
      startLabel={t('settings.server.archiveStart')}
      off={off}
      ready={!!status}
      total={job?.releases}
      job={library || job?.running ? job : null}
      progress={
        job && library
          ? t('settings.server.archiveProgress', { done: job.done, total: job.releases, saved: job.saved, failed: job.failed })
          : t('settings.server.archiveAlbumRunning')
      }
      start={act(api.archiveLibraryScans)}
      stop={act(api.stopScanArchive)}
    />
  )
}
