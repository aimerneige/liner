import type { Editions, EditionsInput } from '../api/client'

const same = (s: string) => s.trim().toLowerCase()

/**
 * What to save for the labels typed for the groups. The main group's label is
 * that of the album that stays; groups without a label, or with that one, stay
 * with it, and groups with one label are one edition.
 */
export function editionsInput(data: Editions, labels: string[], main: number): EditionsInput {
  const own = labels[main] ?? ''
  const out: EditionsInput = { main: own.trim(), editions: [] }
  data.groups.forEach((g, i) => {
    const label = labels[i] ?? ''
    if (i === main || !same(label) || same(label) === same(own)) return
    const id = g.album !== data.base && !out.editions.some((e) => e.id === g.album) ? g.album : undefined
    const there = out.editions.find((e) => same(e.label) === same(label))
    if (there) {
      there.songs.push(...g.songs)
      there.id ??= id
    } else out.editions.push({ id, label: label.trim(), songs: [...g.songs] })
  })
  return out
}
