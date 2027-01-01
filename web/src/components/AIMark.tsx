import { Sparkles } from 'lucide-react'
import type { AlbumDetail } from '../api/client'
import { useT } from '../i18n'
import { usePartNames } from '../lib/originals'

/**
 * Says that a picture is no scan: an image model made it from one. Shown
 * wherever such a picture is. `where` says which of several it is.
 */
export function AIMark({ where, all, icon = false }: {
  where?: string
  /** the whole of it, when `where` is shortened */
  all?: string
  /** where there is no room for words */
  icon?: boolean
}) {
  const t = useT()
  const label = t('packaging.ai.mark')
  const hint = (all ? t('packaging.ai.markOf', { parts: all }) + '\n' : '') + t('packaging.ai.markHint')
  return (
    <span className="chip ai-mark" title={hint} role={icon ? 'img' : undefined} aria-label={icon ? `${label}: ${hint}` : undefined}>
      <Sparkles size={11} aria-hidden="true" />
      {icon ? 'AI' : where ? t('packaging.ai.markOf', { parts: where }) : label}
    </span>
  )
}

/** how many parts are named beside a case; the others are in the tooltip */
const NAMED = 3

/** Which printed parts of a case are no scans; nothing when all are. */
export function CaseAIMark({ album }: { album: AlbumDetail }) {
  const names = usePartNames(album)
  const off = { obi: !album.packaging?.obiEnabled, slipcase: !album.packaging?.slipcaseEnabled }
  const parts = [
    ...new Set(
      album.assets
        .filter((a) => a.ai && !(a.kind === 'obi' ? off.obi : a.kind.startsWith('slipcase') && off.slipcase))
        .map((a) => names.use({ kind: a.kind, discNo: a.discNo })),
    ),
  ]
  if (!parts.length) return null
  const list = (of: string[]) => of.join(', ')
  return <AIMark where={list(parts.slice(0, NAMED)) + (parts.length > NAMED ? '…' : '')} all={parts.length > NAMED ? list(parts) : undefined} />
}
