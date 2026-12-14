import type { ArtistRef } from '../api/client'

export interface CreditPart {
  text: string
  id?: string
}

/**
 * Cut a credit into the artists named in it and the text between them, so it
 * still reads as printed ("H△G × Mili"). Names set by hand that the credit
 * does not contain are listed instead.
 */
export function creditParts(credit: string, artists: ArtistRef[]): CreditPart[] {
  const parts: CreditPart[] = []
  let at = 0
  for (const a of artists) {
    const i = credit.indexOf(a.name, at)
    if (i < 0) return artists.flatMap((x, n) => [...(n ? [{ text: ' / ' }] : []), { text: x.name, id: x.id }])
    if (i > at) parts.push({ text: credit.slice(at, i) })
    parts.push({ text: a.name, id: a.id })
    at = i + a.name.length
  }
  if (at < credit.length) parts.push({ text: credit.slice(at) })
  return parts
}
