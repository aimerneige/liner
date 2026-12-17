/**
 * Filename patterns such as "%track% - %title%_%artist%". Each %field%
 * captures text; everything else must appear literally. Greedy matching
 * lets earlier fields take as much as they can, so in
 * "02 - Song_Remix_Singer" the title is "Song_Remix" and the artist the
 * part after the last "_".
 */
export const PLACEHOLDERS: Record<string, string | null> = {
  track: 'TRACKNUMBER',
  disc: 'DISCNUMBER',
  title: 'TITLE',
  artist: 'ARTIST',
  album: 'ALBUM',
  albumartist: 'ALBUMARTIST',
  year: 'DATE',
  genre: 'GENRE',
  skip: null,
}

export interface Compiled {
  re: RegExp
  keys: (string | null)[]
}

/** why a pattern does not compile: an unknown %field%, or none at all */
export type PatternError = { error: 'unknownField'; name: string } | { error: 'noFields' }

export function compile(pattern: string, greedy = true): Compiled | PatternError {
  const parts = pattern.split(/(%[a-z]+%)/i)
  const keys: (string | null)[] = []
  let src = '^'
  for (const p of parts) {
    const m = /^%([a-z]+)%$/i.exec(p)
    if (!m) {
      // Literal text; spaces are optional ("12- x" matches "%track% - %title%").
      src += p
        .split(/\s+/)
        .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('\\s*')
      continue
    }
    const name = m[1].toLowerCase()
    if (!(name in PLACEHOLDERS)) return { error: 'unknownField', name }
    keys.push(PLACEHOLDERS[name])
    if (name === 'track' || name === 'disc') src += '\\s*(\\d+)\\s*'
    else if (name === 'year') src += '(\\d{4})'
    else src += greedy ? '(.+)' : '(.+?)'
  }
  if (!keys.length) return { error: 'noFields' }
  return { re: new RegExp(src + '$', 'u'), keys }
}

/** Fields extracted from text, or null when it does not match. */
export function extract(text: string, c: Compiled): Record<string, string> | null {
  const m = c.re.exec(text)
  if (!m) return null
  const out: Record<string, string> = {}
  c.keys.forEach((k, i) => {
    if (!k) return
    let v = m[i + 1].trim()
    if (k === 'TRACKNUMBER' || k === 'DISCNUMBER') v = String(parseInt(v, 10))
    if (v) out[k] = v
  })
  return out
}

export const PRESETS = [
  '%track% - %title%',
  '%track% - %artist% - %title%',
  '%track% - %title%_%artist%',
  '%track%. %title%',
  '%disc%-%track% %title%',
  '%artist% - %title%',
]

export const FOLDER_PRESETS = ['%albumartist% - %album%', '%album%', '%albumartist% - %album% (%year%)', '[%skip%][%skip%][%album%][%albumartist%]%skip%']
