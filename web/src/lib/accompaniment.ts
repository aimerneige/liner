import type { Song } from '../api/client'
import { allTitles } from './songTitles'

const ACC_RE = /off[\s_-]?vocal|inst(?:rumental)?|karaoke|minus[\s_-]?one|backing|伴奏|纯音乐|卡拉\s*ok|无人声|無人声/i

export function isLikelyAccompaniment(title: string): boolean {
  return ACC_RE.test(title)
}

/** does its title say so, in whichever language it has one? */
export const isTitledAccompaniment = (s: Song) => allTitles(s).some(isLikelyAccompaniment)

function normalizeBase(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】/g, ' ')
    .replace(ACC_RE, ' ')
    .replace(/[\s\-_~～·•.,!?'"`]+/g, ' ')
    .trim()
}

/** How well two songs' titles agree: 2 the same in some language, 1 one within the other, 0 not at all. */
function sameBase(a: Song, b: Song): 0 | 1 | 2 {
  const bases = (s: Song) => allTitles(s).map(normalizeBase).filter(Boolean)
  const x = bases(a)
  const y = bases(b)
  if (x.some((p) => y.includes(p))) return 2
  return x.some((p) => y.some((q) => p.includes(q) || q.includes(p))) ? 1 : 0
}

/** marked as accompaniment by hand, or its title says so */
function looksLikeAccompaniment(s: Song): boolean {
  return s.kind === 'accompaniment' || isTitledAccompaniment(s)
}

function scoreCandidate(candidate: Song, vocal: Song): number {
  let score = 0
  const likely = looksLikeAccompaniment(candidate)
  if (likely) score += 100
  score += sameBase(candidate, vocal) * 40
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
  if (vocal.kind || isTitledAccompaniment(vocal)) return undefined
  let best: { song: Song; score: number } | undefined
  for (const t of tracks) {
    if (t.id === vocal.id || !looksLikeAccompaniment(t)) continue
    if (!sameBase(t, vocal)) continue
    const score = scoreCandidate(t, vocal)
    if (!best || score > best.score) best = { song: t, score }
  }
  return best && best.score >= 140 ? best.song : undefined
}

/** Is this track an accompaniment: bound to a song, marked, or titled like one? */
export function isAccompanimentTrack(s: Song): boolean {
  return !!s.vocalSongId || s.kind === 'accompaniment' || (!s.accompanimentSongId && isTitledAccompaniment(s))
}

/** Sort candidate original songs for an accompaniment: same title and length first, other accompaniments last. */
export function sortVocalCandidates(tracks: Song[], acc: Song): Song[] {
  const score = (t: Song) => {
    let s = 0
    if (isAccompanimentTrack(t)) s -= 200
    s += sameBase(t, acc) * 40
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
