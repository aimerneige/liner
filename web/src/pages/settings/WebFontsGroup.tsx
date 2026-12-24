import { Download, Square, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { serverErrorMessage, useT } from '../../i18n'
import { Disclosure } from '../../components/Disclosure'
import { formatBytes } from '../../lib/useScanArchive'
import { STYLE_FONT, styleFaceNames } from '../../lumina/core/fonts'
import { SONG_LANGS } from '../../lumina/core/songLang'
import type { StyleId } from '../../lumina/core/store'
import { downloadWebFonts, refreshWebFonts, removeWebFont, stopWebFonts, useWebFonts } from '../../lumina/core/webFonts'
import { toast } from '../../store/ui'
import { Group, Row } from './parts'

/** what the lyric styles show without anything chosen */
const DEFAULTS = new Set((Object.keys(STYLE_FONT) as StyleId[]).flatMap((s) => SONG_LANGS.flatMap((l) => styleFaceNames(s, l))))

/** The lyric fonts that are too large to ship: downloaded to the server for everyone. */
export function WebFontsGroup() {
  const t = useT()
  const status = useWebFonts((s) => s.status)
  const [busy, setBusy] = useState(false)
  useEffect(() => void refreshWebFonts(), [])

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
  const fonts = status?.fonts ?? []
  const job = status?.job
  const queue = job?.running ? job.queue : []
  const absent = fonts.filter((f) => !f.sheets.length)
  const sum = (list: typeof fonts) => formatBytes(list.reduce((n, f) => n + f.size, 0))

  return (
    <Group title={t('settings.server.fonts.title')}>
      <Row stacked label={t('settings.server.fonts.label')} hint={t('settings.server.fonts.hint')}>
        <div className="set-inline">
          {job?.running ? (
            <>
              <span role="status">
                <span className="spinner" />{' '}
                {t('lyrics.lumina.settings.fontDownloading', {
                  percent: job.total ? Math.min(100, Math.floor((job.loaded / job.total) * 100)) : 0,
                  loaded: formatBytes(job.loaded),
                  total: formatBytes(job.total),
                })}
              </span>
              <button className="btn" disabled={busy} onClick={() => void run(stopWebFonts)}>
                <Square size={14} /> {t('packaging.release.keepStop')}
              </button>
            </>
          ) : (
            absent.length > 0 && (
              <button className="btn" disabled={busy} onClick={() => void run(() => downloadWebFonts(absent))}>
                <Download size={15} /> {t('settings.server.fonts.all', { size: sum(absent) })}
              </button>
            )
          )}
        </div>
        {job?.error && (
          <div className="set-error" role="alert">
            {serverErrorMessage(job.error)}
          </div>
        )}
        {fonts.length > 0 && (
          <Disclosure summary={t('settings.server.fonts.list', { count: fonts.length - absent.length, total: fonts.length })}>
            <ul className="set-fonts">
              {fonts.map((f) => (
                <li key={f.id}>
                  <span>
                    {f.family}
                    <small>
                      {formatBytes(f.size)}
                      {DEFAULTS.has(f.family) && ` · ${t('settings.server.fonts.byStyle')}`}
                    </small>
                  </span>
                  {f.sheets.length ? (
                    <button className="btn sm ghost" disabled={busy} aria-label={t('lyrics.lumina.settings.fontRemove', { name: f.family })} onClick={() => void run(() => removeWebFont(f.id))}>
                      <Trash2 size={14} /> {t('common.actions.delete')}
                    </button>
                  ) : queue.includes(f.id) ? (
                    <small>
                      {queue[0] === f.id && <span className="spinner" />} {t(queue[0] === f.id ? 'settings.server.fonts.running' : 'settings.server.fonts.waiting')}
                    </small>
                  ) : (
                    <button className="btn sm" disabled={busy} aria-label={`${t('settings.server.fonts.get')} ${f.family}`} onClick={() => void run(() => downloadWebFonts([f]))}>
                      <Download size={14} /> {t('settings.server.fonts.get')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </Disclosure>
        )}
      </Row>
    </Group>
  )
}
