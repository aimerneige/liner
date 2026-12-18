import type { AlbumDetail, CreditRole, Release, ReleaseImage } from '../api/client'
import type { SheetKind } from '../packaging/sheets'

/** where a scan can go in the editor; `disc:2` is the label of disc 2 */
export type ScanTarget = 'cover' | SheetKind | `disc:${number}`

export const targetDisc = (t: ScanTarget) => (t.startsWith('disc:') ? Number(t.slice(5)) : undefined)

/** The release has no disc of any kind. */
export const onlyDigital = (r: Pick<Release, 'media'>) => r.media.length > 0 && r.media.every((m) => m.format === 'Digital Media')

/** types that are no finished picture of a part */
const UNUSABLE = ['Raw/Unedited', 'Watermark', 'Matrix/Runout']

/** The parts of the album that have an uploaded picture. */
export function filledTargets(album: Pick<AlbumDetail, 'assets' | 'booklet'>): Set<ScanTarget> {
  const out = new Set<ScanTarget>()
  for (const a of album.assets) {
    if (a.kind === 'front' || a.kind === 'booklet_back') out.add('booklet').add('jacket')
    else if (a.kind === 'back') out.add('inlay').add('jacket')
    else if (a.kind === 'back_inside') out.add('inlayInside').add('jacketInside')
    else if (a.kind === 'obi' || a.kind === 'slipcase') out.add(a.kind)
    else if (a.kind === 'disc') out.add(`disc:${a.discNo ?? 1}`)
  }
  if (album.booklet.some((p) => p.imageUrl)) out.add('page')
  return out
}

/**
 * Where each scan probably belongs, by the Cover Art Archive's types. Every part
 * gets one scan, the booklet pages all of theirs; parts in `filled` get none.
 */
export function guessTargets(images: ReleaseImage[], o: { plastic: boolean; discs: number[]; filled: Set<ScanTarget> }): (ScanTarget | undefined)[] {
  const used = new Set(o.filled)
  const discs = o.discs.filter((no) => !used.has(`disc:${no}`))
  const once = (t: ScanTarget) => {
    if (used.has(t)) return undefined
    used.add(t)
    return t
  }
  // a paper case is one sheet, of which the front and the back may be scanned apart
  let paperBack = used.has('jacket')
  // the unfolded cover, back and front on one scan, rather than the front alone
  const unfolded = o.plastic && images.some(({ types }) => types.includes('Front') && types.includes('Booklet') && !types.some((x) => UNUSABLE.includes(x)))
  return images.map(({ types }): ScanTarget | undefined => {
    const is = (...names: string[]) => types.some((t) => names.includes(t))
    if (is(...UNUSABLE)) return undefined
    if (is('Obi')) return once('obi')
    if (is('Front')) return unfolded && !is('Booklet') ? undefined : once(o.plastic ? 'booklet' : 'jacket')
    if (is('Back')) {
      if (o.plastic) return once('inlay')
      if (paperBack) return undefined
      paperBack = true
      return 'jacket'
    }
    if (is('Tray')) return o.plastic ? once('inlayInside') : undefined
    if (is('Booklet', 'Liner')) return o.filled.has('page') ? undefined : 'page'
    if (is('Medium')) {
      const no = discs.shift()
      return no === undefined ? undefined : `disc:${no}`
    }
    return undefined
  })
}

/** Where to look for more scans: the album's VGMdb page, or else a search there. */
export const vgmdbUrl = (r: Pick<Release, 'vgmdb' | 'catalogNo' | 'title'>) =>
  r.vgmdb ?? 'https://vgmdb.net/search?q=' + encodeURIComponent(r.catalogNo[0] ?? r.title)

export const CREDIT_ROLES: CreditRole[] = ['composer', 'lyricist', 'arranger', 'vocal', 'producer']

export interface CreditLine {
  role: CreditRole
  /** `tracks` is empty for somebody credited on every song */
  people: { name: string; tracks: string }[]
}

/** "1–3, 5" */
function ranges(nos: number[], prefix: string) {
  const out: string[] = []
  for (let i = 0; i < nos.length; ) {
    let j = i
    while (nos[j + 1] === nos[j] + 1) j++
    out.push(prefix + nos[i] + (j > i ? `–${nos[j]}` : ''))
    i = j + 1
  }
  return out.join(', ')
}

/** The credits as a booklet prints them: for each role, who did which tracks. */
export function creditLines(album: Pick<AlbumDetail, 'discs'>, songs: Release['songs']): CreditLine[] {
  const discs = album.discs.filter((d) => d.tracks.length)
  const all = new Set<string>()
  const byRole = new Map<CreditRole, Map<string, Set<string>>>()
  for (const d of discs) {
    for (const [i, s] of d.tracks.entries()) {
      const key = `${d.no}/${s.track || i + 1}`
      all.add(key)
      for (const role of CREDIT_ROLES) {
        for (const name of songs[s.id]?.credits?.[role] ?? []) {
          const people = byRole.get(role) ?? new Map<string, Set<string>>()
          byRole.set(role, people)
          people.set(name, (people.get(name) ?? new Set()).add(key))
        }
      }
    }
  }
  return CREDIT_ROLES.flatMap((role) => {
    const people = byRole.get(role)
    if (!people) return []
    return {
      role,
      people: [...people].map(([name, keys]) => ({
        name,
        tracks:
          keys.size === all.size
            ? ''
            : discs
                .map((d) => {
                  const nos = [...keys].filter((k) => k.startsWith(`${d.no}/`)).map((k) => Number(k.split('/')[1]))
                  return ranges(nos.sort((a, b) => a - b), discs.length > 1 ? `${d.no}-` : '')
                })
                .filter(Boolean)
                .join(', '),
      })),
    }
  })
}
