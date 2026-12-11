import type { Song } from '../api/client'

const ACC_RE = /off[\s_-]?vocal|inst(?:rumental)?|karaoke|minus[\s_-]?one|backing|伴奏|纯音乐|卡拉\s*ok|无人声|無人声/i

export function isLikelyAccompaniment(title: string): boolean {
  return ACC_RE.test(title)
}

function normalizeBase(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】/g, ' ')
    .replace(ACC_RE, ' ')
    .replace(/[\s\-_~～·•.,!?'"`]+/g, ' ')
    .trim()
}

/** marked as accompaniment by hand, or its title says so */
function looksLikeAccompaniment(s: Song): boolean {
  return s.kind === 'accompaniment' || isLikelyAccompaniment(s.title)
}

function scoreCandidate(candidate: Song, vocal: Song): number {
  let score = 0
  const likely = looksLikeAccompaniment(candidate)
  if (likely) score += 100
  const baseV = normalizeBase(vocal.title)
  const baseC = normalizeBase(candidate.title)
  if (baseV && baseC) {
    if (baseC === baseV) score += 80
    else if (baseC.includes(baseV) || baseV.includes(baseC)) score += 40
  }
  if (vocal.duration > 0 && candidate.duration > 0) {
    const diff = Math.abs(vocal.duration - candidate.duration)
    if (diff <= 3) score += 30
    else if (diff <= 10) score += 15
  }
  return score
}

/** Sort candidate tracks for a vocal song: likely matching instrumentals first. */
export function sortAccompanimentCandidates(tracks: Song[], vocal: Song): Song[] {
  return tracks
    .filter((t) => t.id !== vocal.id)
    .map((t, idx) => ({ t, idx, score: scoreCandidate(t, vocal) }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((x) => x.t)
}

/** Guess a confident accompaniment match within the same album (used for batch assist). */
export function guessAccompaniment(tracks: Song[], vocal: Song): Song | undefined {
  if (vocal.kind || isLikelyAccompaniment(vocal.title)) return undefined
  const baseV = normalizeBase(vocal.title)
  if (!baseV) return undefined
  let best: { song: Song; score: number } | undefined
  for (const t of tracks) {
    if (t.id === vocal.id || !looksLikeAccompaniment(t)) continue
    const baseC = normalizeBase(t.title)
    if (!baseC) continue
    if (baseC !== baseV && !baseC.includes(baseV) && !baseV.includes(baseC)) continue
    const score = scoreCandidate(t, vocal)
    if (!best || score > best.score) best = { song: t, score }
  }
  return best && best.score >= 140 ? best.song : undefined
}

/** Is this track an accompaniment: bound to a song, marked, or titled like one? */
export function isAccompanimentTrack(s: Song): boolean {
  return !!s.vocalSongId || s.kind === 'accompaniment' || (!s.accompanimentSongId && isLikelyAccompaniment(s.title))
}

/** Sort candidate original songs for an accompaniment: same title and length first, other accompaniments last. */
export function sortVocalCandidates(tracks: Song[], acc: Song): Song[] {
  const base = normalizeBase(acc.title)
  const score = (t: Song) => {
    let s = 0
    if (isAccompanimentTrack(t)) s -= 200
    const b = normalizeBase(t.title)
    if (base && b) {
      if (b === base) s += 80
      else if (b.includes(base) || base.includes(b)) s += 40
    }
    if (acc.duration > 0 && t.duration > 0) {
      const diff = Math.abs(acc.duration - t.duration)
      if (diff <= 3) s += 30
      else if (diff <= 10) s += 15
    }
    return s
  }
  return tracks
    .filter((t) => t.id !== acc.id)
    .map((t, idx) => ({ t, idx, s: score(t) }))
    .sort((a, b) => b.s - a.s || a.idx - b.idx)
    .map((x) => x.t)
}
