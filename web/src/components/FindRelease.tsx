import { Pencil, Search } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import type { Refetch, ReleaseCandidate, Wish } from '../api/client'
import { useT } from '../i18n'
import { toast } from '../store/ui'
import { PickDialog } from './PickDialog'
import './editor.css'

export const facts = (w: Pick<Wish, 'catalogNo' | 'date' | 'country' | 'format'>) => [w.catalogNo, w.date, w.country, w.format].filter(Boolean).join(' · ')

interface Props {
  open: boolean
  title: string
  hint: string
  search: (text: string, refetch?: Refetch) => Promise<ReleaseCandidate[]>
  onClose: () => void
  /** the dialog closes once this is done */
  onPick: (releaseId: string) => Promise<void>
  /** for a record MusicBrainz does not have */
  onManual?: (title: string) => void
}

/** Finds a release at MusicBrainz by words, a catalogue number or a barcode. */
export function FindRelease({ open, title, hint, search: find, onClose, onPick, onManual }: Props) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [asked, setAsked] = useState('')
  const [found, setFound] = useState<ReleaseCandidate[]>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) return
    setQuery('')
    setFound(undefined)
  }, [open])
  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    try {
      await f()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const search = (e: FormEvent) => {
    e.preventDefault()
    const text = query.trim()
    void run(async () => {
      setFound(await find(text))
      setAsked(text)
    })
  }
  return (
    <PickDialog
      open={open}
      label={title}
      title={title}
      subtitle={hint}
      onClose={onClose}
      busy={busy}
      onRefetch={found && (() => void run(async () => setFound(await find(asked, 1))))}
      head={
        <form noValidate className="pick-search" onSubmit={search}>
          <input
            autoFocus
            className="input"
            value={query}
            maxLength={160}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('packaging.release.searchHint')}
            aria-label={t('packaging.covers.searchText')}
          />
          <button className="btn" disabled={busy || !query.trim()}>
            {busy ? <span className="spinner" /> : <Search size={15} />} {t('packaging.covers.search')}
          </button>
        </form>
      }
    >
      {found?.length === 0 && <div className="empty pick-empty">{t('packaging.release.none')}</div>}
      {found?.map((c) => (
        <button
          key={c.id}
          type="button"
          className="rel-row"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await onPick(c.id)
              onClose()
            })
          }
        >
          <span className="rel-text">
            <b>{c.title}</b>
            <span>{c.artist}</span>
            <span className="faint">{facts({ ...c, catalogNo: c.catalogNo.join(', '), format: c.formats.join(' + ') })}</span>
          </span>
        </button>
      ))}
      {onManual && (
        <button type="button" className="btn ghost wish-manual" onClick={() => onManual(found?.length === 0 ? asked : '')}>
          <Pencil size={15} /> {t('library.wishes.manual')}
        </button>
      )}
    </PickDialog>
  )
}
