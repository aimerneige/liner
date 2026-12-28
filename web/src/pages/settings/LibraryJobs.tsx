import { HardDriveDownload, Images, Search, Square } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { api, type ScanArchiveJob } from '../../api/client'
import { ErrorDetail } from '../../components/ErrorDetail'
import { serverErrorMessage, useT } from '../../i18n'
import { formatBytes, useScanArchive } from '../../lib/useScanArchive'
import { toast, useUI } from '../../store/ui'
import { Group, Row } from './parts'

/** What the server can do for all albums at once, slowly and in the background. */
export function LibraryJobs({ onFanart }: { onFanart: () => void }) {
  const fanart = useUI((s) => !!s.me?.fanart)
  const archive = useUI((s) => !!s.me?.scanArchive)
  return (
    <Group>
      <ReleaseScan />
      {fanart && <FanartScan onEnd={onFanart} />}
      {archive && <LibraryArchive />}
    </Group>
  )
}

interface Job {
  running: boolean
  stopped?: boolean
  error?: string
  lastFailure?: string
}

function JobRow({ label, hint, icon, startLabel, ready, job, progress, start, stop }: {
  label: string
  hint: ReactNode
  icon: ReactNode
  startLabel: string
  /** whether a job runs is known */
  ready: boolean
  /** the one running, or the last one if it is to be summed up */
  job?: Job | null
  progress: string
  start: () => Promise<void>
  stop: () => Promise<void>
}) {
  const t = useT()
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
        ) : (
          <button className="btn" disabled={busy || !ready} onClick={() => void run(start)}>
            {busy ? <span className="spinner" /> : icon} {startLabel}
          </button>
        )}
      </div>
      {job && !job.running && (
        <>
          <small>
            {[t(job.stopped || job.error ? 'settings.server.archiveStopped' : 'settings.server.archiveDone'), progress, serverErrorMessage(job.error)]
              .filter(Boolean)
              .join(' ')}
          </small>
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
function ReleaseScan() {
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
      progress={job ? t('settings.releases.scanProgress', { done: job.done, total: job.albums, found: job.found, failed: job.failed }) : ''}
      start={() => api.startReleaseScan().then(setJob)}
      stop={() => api.stopReleaseScan().then(setJob).then(refresh)}
    />
  )
}

/** Asks Fanart.tv about every linked album; onEnd when it is through or stopped. */
function FanartScan({ onEnd }: { onEnd: () => void }) {
  const t = useT()
  const { job, setJob, refresh } = useJob(api.fanartScan)
  const running = !!job?.running
  useEffect(() => (running ? onEnd : undefined), [running, onEnd])
  return (
    <JobRow
      label={t('settings.releases.fanartScan')}
      hint={t('settings.releases.fanartScanHint')}
      icon={<Images size={15} />}
      startLabel={t('settings.releases.scanStart')}
      ready={job !== undefined}
      job={job}
      progress={job ? t('settings.releases.scanProgress', { done: job.done, total: job.albums, found: job.found, failed: job.failed }) : ''}
      start={() => api.startFanartScan().then(setJob)}
      stop={() => api.stopFanartScan().then(setJob).then(refresh)}
    />
  )
}

/** Finds lyrics for all songs without any; under Lyrics, next to the sources it asks. */
export function LyricsScan() {
  const t = useT()
  const { job, setJob, refresh } = useJob(api.lyricsScan)
  return (
    <JobRow
      label={t('settings.server.lyricsScan')}
      hint={t('settings.server.lyricsScanHint')}
      icon={<Search size={15} />}
      startLabel={t('settings.releases.scanStart')}
      ready={job !== undefined}
      job={job}
      progress={job ? t('settings.server.lyricsScanProgress', { done: job.done, total: job.songs, saved: job.saved, failed: job.failed }) : ''}
      start={() => api.startLyricsScan().then(setJob)}
      stop={() => api.stopLyricsScan().then(setJob).then(refresh)}
    />
  )
}

/** Keeps the scans of every linked release on the server, one request every 20 seconds or so. */
function LibraryArchive() {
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
      ready={!!status}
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
