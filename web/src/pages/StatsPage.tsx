import { MobileBack } from '../components/MobileNavigation'
import { useMobile } from '../lib/mobile'
import { AnimatePresence, motion } from 'motion/react'
import { BookOpen, Box, Clock3, Disc3, Flame, Hand, Orbit, PackageOpen, Play, Repeat2, SkipForward, Tag, Trophy } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, sized, type Album, type DustyShelf, type Stats, type StatsBucket } from '../api/client'
import { playAlbum } from '../components/AlbumCard'
import { Cover } from '../components/Cover'
import { useI18n, type TranslateFn } from '../i18n'
import { albumCache } from '../lib/cache'
import { nameHue } from '../lib/color'
import { fmtLong } from '../lib/format'
import { usePlayer } from '../store/player'
import { ListeningDigest } from './ListeningDigest'
import { Choice } from './settings/parts'
import './stats.css'

type Range = 'week' | 'month' | 'year' | 'all'

const DAY = 86_400_000
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** the local start of a range; undefined: all time */
function rangeStart(r: Range, now = new Date()): Date | undefined {
  const today = startOfDay(now)
  if (r === 'week') return new Date(today.getTime() - 6 * DAY)
  if (r === 'month') return new Date(today.getTime() - 29 * DAY)
  if (r === 'year') return new Date(now.getFullYear(), 0, 1)
  return undefined
}

/** a local date as the server writes it: 2026-12-16 */
function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** a time heard: seconds while under a minute */
function fmtHeard(t: TranslateFn, sec: number) {
  return sec > 0 && sec < 59.5 ? t('stats.seconds', { s: Math.round(sec) }) : fmtLong(sec)
}

let cachedStats: { range: Range; stats: Stats } | null = null
let cachedDusty: DustyShelf | null = null

export default function StatsPage() {
  const mobile = useMobile()
  const { t, locale } = useI18n()
  const [range, setRange] = useState<Range>(cachedStats?.range ?? 'month')
  const [stats, setStats] = useState<Stats | null>(cachedStats?.range === range ? cachedStats.stats : null)
  const [error, setError] = useState(false)
  const [dusty, setDusty] = useState<DustyShelf | null>(cachedDusty)
  const [dustyError, setDustyError] = useState(false)

  useEffect(() => {
    const ac = new AbortController()
    setError(false)
    if (cachedStats?.range === range) setStats(cachedStats.stats)
    const from = rangeStart(range)
    api
      .stats({ from: from?.toISOString(), tz: tz() }, ac.signal)
      .then((s) => {
        cachedStats = { range, stats: s }
        setStats(s)
      })
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') setError(true)
      })
    return () => ac.abort()
  }, [range])

  useEffect(() => {
    const ac = new AbortController()
    api
      .dusty(18, ac.signal)
      .then((d) => {
        cachedDusty = d
        setDusty(d)
        setDustyError(false)
      })
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') setDustyError(true)
      })
    return () => ac.abort()
  }, [])

  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }), [locale])
  const first = stats?.totals.firstPlay
  const nothingEver = stats && !first

  return (
    <div className="page stats">
      <div className="page-head">
        {mobile && <MobileBack fallback="/settings" />}
        <div>
          <h1 className="page-title">{t('stats.title')}</h1>
          <div className="page-sub">{first ? t('stats.since', { date: dateFmt.format(new Date(first)) }) : t('stats.sinceNone')}</div>
        </div>
        <span className="spacer" />
        <Choice<Range>
          value={range}
          onChange={setRange}
          options={[
            ['week', t('stats.ranges.week')],
            ['month', t('stats.ranges.month')],
            ['year', t('stats.ranges.year')],
            ['all', t('stats.ranges.all')],
          ]}
        />
      </div>

      {error && !stats && <div className="empty">{t('stats.loadError')}</div>}
      {!stats && !error && <StatsSkeleton />}

      {stats && nothingEver && (
        <div className="st-hello">
          <span className="st-hello-disc" />
          <p>{t('stats.empty')}</p>
        </div>
      )}

      {stats && !nothingEver && <ListeningDigest />}
      {stats && !nothingEver && <StatsBody stats={stats} range={range} t={t} locale={locale} />}

      {(dusty || dustyError) && <DustySection dusty={dusty} error={dustyError} t={t} locale={locale} />}
    </div>
  )
}

function StatsSkeleton() {
  return (
    <div className="st-tiles">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="st-tile skel" style={{ height: 116 }} />
      ))}
    </div>
  )
}

/* ---- everything from the plays ---------------------------------------- */

function StatsBody({ stats, range, t, locale }: { stats: Stats; range: Range; t: TranslateFn; locale: string }) {
  const tot = stats.totals
  const counted = tot.plays
  const rate = counted ? Math.round((tot.completed / counted) * 100) : 0
  const num = useMemo(() => new Intl.NumberFormat(locale), [locale])
  const empty = counted === 0 && tot.skips === 0

  return (
    <>
      <div className="st-tiles">
        <Tile icon={<Clock3 size={16} />} label={t('stats.tiles.time')} value={fmtHeard(t, tot.seconds)} sub={t('stats.tiles.timeSub', { n: tot.activeDays })} hero />
        <Tile icon={<Play size={16} />} label={t('stats.tiles.plays')} value={num.format(counted)} sub={t('stats.tiles.playsSub', { skips: num.format(tot.skips) })} />
        <Tile icon={<Trophy size={16} />} label={t('stats.tiles.whole')} value={num.format(tot.wholeAlbums)} sub={t('stats.tiles.wholeSub')} accent />
        <Tile icon={<Repeat2 size={16} />} label={t('stats.tiles.completion')} value={counted ? `${rate}%` : '—'} sub={t('stats.tiles.completionSub', { completed: num.format(tot.completed) })} meter={counted ? rate / 100 : undefined} />
        <Tile icon={<Disc3 size={16} />} label={t('stats.tiles.heard')} value={num.format(tot.songs)} sub={t('stats.tiles.heardSub', { albums: num.format(tot.albums), artists: num.format(tot.artists) })} />
        <Tile icon={<Flame size={16} />} label={t('stats.tiles.streak')} value={t('stats.tiles.streakValue', { n: tot.streak })} sub={t('stats.tiles.streakSub')} />
      </div>

      {empty ? (
        <div className="empty st-empty-range">{t('stats.emptyRange')}</div>
      ) : (
        <>
          <section className="st-card">
            <h2 className="st-h">{t('stats.activity.days')}</h2>
            {range === 'week' || range === 'month' ? <DayColumns stats={stats} t={t} locale={locale} /> : <Heatmap stats={stats} t={t} locale={locale} />}
          </section>

          <div className="st-grid two">
            <section className="st-card">
              <h2 className="st-h">{t('stats.activity.hours')}</h2>
              <Columns
                bars={stats.hours.map((h) => ({
                  key: h.key,
                  value: h.seconds,
                  label: Number(h.key) % 6 === 0 ? h.key.padStart(2, '0') : '',
                  tip: t('stats.activity.hourTip', { hour: h.key, plays: h.plays, time: fmtHeard(t, h.seconds) }),
                }))}
              />
            </section>
            <section className="st-card">
              <h2 className="st-h">{t('stats.activity.weekdays')}</h2>
              <Bars
                rows={stats.weekdays.map((d, i) => ({
                  key: d.key,
                  label: t(`stats.weekdays.${WEEKDAYS[i]}`),
                  value: d.seconds,
                  shown: fmtHeard(t, d.seconds),
                  tip: t('stats.activity.weekdayTip', { day: t(`stats.weekdays.${WEEKDAYS[i]}`), plays: d.plays, time: fmtHeard(t, d.seconds) }),
                }))}
              />
            </section>
          </div>

          <div className="st-grid two">
            <WholeAlbums stats={stats} t={t} />
            <TopAlbums stats={stats} t={t} />
          </div>

          <div className="st-grid two">
            <TopSongs stats={stats} t={t} />
            <TopArtists stats={stats} t={t} />
          </div>
        </>
      )}

      <Looks stats={stats} t={t} num={num} />

      {!empty && (
        <div className="st-grid three">
          <section className="st-card">
            <h2 className="st-h">{t('stats.mix.decades')}</h2>
            <Columns
              bars={stats.decades.map((d) => ({
                key: d.key,
                value: d.plays,
                label: d.key,
                tip: `${t('stats.mix.decade', { n: d.key })} · ${t('stats.top.plays', { n: d.plays })}`,
              }))}
              short
            />
          </section>
          <section className="st-card">
            <h2 className="st-h">{t('stats.mix.sources')}</h2>
            <Bars rows={stats.sources.map((s) => ({ key: s.key, label: sourceLabel(t, s.key), value: s.plays, shown: num.format(s.plays) }))} />
          </section>
          <section className="st-card">
            <h2 className="st-h">{t('stats.mix.genres')}</h2>
            {stats.genres.length ? (
              <Bars rows={stats.genres.map((g) => ({ key: g.key, label: g.key, value: g.plays, shown: num.format(g.plays) }))} />
            ) : (
              <div className="st-none">{t('stats.top.none')}</div>
            )}
          </section>
        </div>
      )}

      {stats.recent.length > 0 && <Recent stats={stats} t={t} locale={locale} />}
    </>
  )
}

function sourceLabel(t: TranslateFn, key: string) {
  const known = ['library', 'album', 'cabinet', 'inspector', 'artist', 'search', 'restored', 'stats'] as const
  return (known as readonly string[]).includes(key) ? t(`stats.sources.${key as (typeof known)[number]}`) : t('stats.sources.other')
}

function Tile({ icon, label, value, sub, hero, accent, meter }: { icon: ReactNode; label: string; value: string; sub: string; hero?: boolean; accent?: boolean; meter?: number }) {
  return (
    <div className={'st-tile' + (hero ? ' hero' : '') + (accent ? ' accent' : '')}>
      <div className="st-tile-label">
        {icon}
        {label}
      </div>
      <div className="st-tile-value">{value}</div>
      <div className="st-tile-sub">{sub}</div>
      {meter !== undefined && (
        <div className="st-meter">
          <motion.span initial={{ width: 0 }} animate={{ width: `${meter * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 22 }} />
        </div>
      )}
    </div>
  )
}

/* ---- charts ------------------------------------------------------------ */

interface Bar {
  key: string
  value: number
  label: string
  tip?: string
}

/** single-series columns from one baseline, with a tooltip per column */
function Columns({ bars, short }: { bars: Bar[]; short?: boolean }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...bars.map((b) => b.value))
  return (
    <div className={'st-cols' + (short ? ' short' : '')} onPointerLeave={() => setHover(null)}>
      {bars.map((b, i) => (
        <div key={b.key} className={'st-col' + (hover === i ? ' on' : '')} onPointerEnter={() => setHover(i)}>
          <div className="st-col-track">
            <motion.span
              className={'st-col-bar' + (b.value === 0 ? ' zero' : '')}
              initial={{ height: 0 }}
              animate={{ height: `${(b.value / max) * 100}%` }}
              transition={{ type: 'spring', stiffness: 160, damping: 24, delay: Math.min(i, 40) * 0.01 }}
            />
          </div>
          <div className="st-col-label">{b.label}</div>
          <AnimatePresence>
            {hover === i && b.tip && (
              <motion.div className="st-tip" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                {b.tip}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  )
}

/** labelled horizontal bars, the value at the end */
function Bars({ rows }: { rows: { key: string; label: string; value: number; shown: string; tip?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div className="st-bars">
      {rows.map((r, i) => (
        <div key={r.key} className="st-bar" title={r.tip}>
          <span className="st-bar-label">{r.label}</span>
          <span className="st-bar-track">
            <motion.span
              className="st-bar-fill"
              initial={{ width: 0 }}
              animate={{ width: `${(r.value / max) * 100}%` }}
              transition={{ type: 'spring', stiffness: 140, damping: 24, delay: i * 0.03 }}
            />
          </span>
          <span className="st-bar-value">{r.shown}</span>
        </div>
      ))}
    </div>
  )
}

function DayColumns({ stats, t, locale }: { stats: Stats; t: TranslateFn; locale: string }) {
  const by = new Map(stats.days.map((d) => [d.key, d]))
  const fmt = new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' })
  const wd = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  const start = startOfDay(new Date(stats.from))
  const days: Date[] = []
  for (let d = start; d <= new Date(stats.to); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) days.push(d)
  const few = days.length <= 7
  return (
    <Columns
      bars={days.map((d, i) => {
        const b: StatsBucket | undefined = by.get(dayKey(d))
        return {
          key: dayKey(d),
          value: b?.seconds ?? 0,
          label: few ? wd.format(d) : i % 5 === 0 || i === days.length - 1 ? fmt.format(d) : '',
          tip: t('stats.activity.dayTip', { date: fmt.format(d), plays: b?.plays ?? 0, time: fmtHeard(t, b?.seconds ?? 0) }),
        }
      })}
    />
  )
}

/** a year of days, a column a week, darker for more listening */
function Heatmap({ stats, t, locale }: { stats: Stats; t: TranslateFn; locale: string }) {
  const [hover, setHover] = useState<{ x: number; y: number; tip: string } | null>(null)
  const by = new Map(stats.days.map((d) => [d.key, d]))
  const to = startOfDay(new Date(stats.to))
  let from = startOfDay(new Date(stats.from))
  if (to.getTime() - from.getTime() > 364 * DAY) from = new Date(to.getTime() - 364 * DAY)
  // start on a Monday
  from = new Date(from.getFullYear(), from.getMonth(), from.getDate() - ((from.getDay() + 6) % 7))
  const max = Math.max(1, ...stats.days.map((d) => d.seconds))
  const fmt = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' })
  const month = new Intl.DateTimeFormat(locale, { month: 'short' })
  const weeks: Date[][] = []
  for (let d = from; d <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    if ((d.getDay() + 6) % 7 === 0) weeks.push([])
    weeks[weeks.length - 1].push(d)
  }
  const level = (s: number) => (s <= 0 ? 0 : Math.min(4, Math.ceil((s / max) * 4)))
  return (
    <div className="st-heat-wrap" onPointerLeave={() => setHover(null)}>
      <div className="st-heat">
        <div className="st-heat-days">
          {WEEKDAYS.map((w, i) => (
            <span key={w}>{i % 2 === 0 ? t(`stats.weekdays.${w}`) : ''}</span>
          ))}
        </div>
        {weeks.map((w, i) => (
          <div key={i} className="st-heat-week">
            <span className="st-heat-month">{w[0].getDate() <= 7 ? month.format(w[0]) : ''}</span>
            {w.map((d) => {
              const b = by.get(dayKey(d))
              const out = d < startOfDay(new Date(stats.from))
              return (
                <span
                  key={dayKey(d)}
                  className={'st-heat-cell l' + level(b?.seconds ?? 0) + (out ? ' out' : '')}
                  onPointerEnter={(e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                    const p = (e.currentTarget as HTMLElement).closest('.st-heat-wrap')!.getBoundingClientRect()
                    setHover({
                      x: r.left - p.left + r.width / 2,
                      y: r.top - p.top,
                      tip: t('stats.activity.dayTip', { date: fmt.format(d), plays: b?.plays ?? 0, time: fmtHeard(t, b?.seconds ?? 0) }),
                    })
                  }}
                />
              )
            })}
          </div>
        ))}
      </div>
      <div className="st-heat-legend">
        {t('stats.activity.less')}
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className={'st-heat-cell l' + l} />
        ))}
        {t('stats.activity.more')}
      </div>
      {hover && (
        <div className="st-tip fixed" style={{ left: hover.x, top: hover.y }}>
          {hover.tip}
        </div>
      )}
    </div>
  )
}

/* ---- albums, songs, artists -------------------------------------------- */

function AlbumLink({ album, gone, children, className }: { album: Album; gone?: boolean; children: ReactNode; className?: string }) {
  if (gone || !album.id) return <div className={className}>{children}</div>
  return (
    // only a whole album may stand in the cache for the album page
    <Link className={className} to={`/album/${album.id}`} onClick={() => album.name && albumCache.set(album.id, album)}>
      {children}
    </Link>
  )
}

function WholeAlbums({ stats, t }: { stats: Stats; t: TranslateFn }) {
  return (
    <section className="st-card st-whole">
      <h2 className="st-h">
        <Trophy size={16} /> {t('stats.whole.title')}
      </h2>
      <div className="st-h-sub">{t('stats.whole.sub')}</div>
      {stats.whole.length === 0 ? (
        <div className="st-none">{t('stats.whole.empty')}</div>
      ) : (
        <div className="st-whole-list">
          {stats.whole.slice(0, 6).map((a, i) => (
            <AlbumLink key={(a.album.id || a.album.name) + i} album={a.album} gone={a.gone} className="st-whole-item">
              <div className="st-whole-art">
                <span className="st-whole-disc" />
                <Cover src={sized(a.album.coverUrl, 300)} className="st-whole-cover" fallback={a.album.name.slice(0, 1)} />
                {i === 0 && <span className="st-crown">1</span>}
              </div>
              <div className="st-whole-name">{a.album.name}</div>
              <div className="st-whole-artist">{a.album.artist}</div>
              <div className="st-whole-count">{t('stats.whole.times', { n: a.whole })}</div>
            </AlbumLink>
          ))}
        </div>
      )}
    </section>
  )
}

function TopAlbums({ stats, t }: { stats: Stats; t: TranslateFn }) {
  return (
    <section className="st-card">
      <h2 className="st-h">{t('stats.top.albums')}</h2>
      {stats.albums.length === 0 ? (
        <div className="st-none">{t('stats.top.none')}</div>
      ) : (
        <ol className="st-rank">
          {stats.albums.map((a, i) => (
            <li key={(a.album.id || a.album.name) + i}>
              <AlbumLink album={a.album} gone={a.gone} className="st-rank-row">
                <span className="st-rank-no">{i + 1}</span>
                <Cover src={sized(a.album.coverUrl, 120)} className="st-rank-cover" fallback={a.album.name.slice(0, 1)} />
                <span className="st-rank-main">
                  <span className="st-rank-title">{a.album.name}</span>
                  <span className="st-rank-sub">{a.gone ? t('stats.top.gone') : a.album.artist}</span>
                </span>
                <span className="st-rank-value">{t('stats.top.plays', { n: a.plays })}</span>
              </AlbumLink>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function TopSongs({ stats, t }: { stats: Stats; t: TranslateFn }) {
  const navigate = useNavigate()
  return (
    <section className="st-card">
      <h2 className="st-h">{t('stats.top.songs')}</h2>
      {stats.songs.length === 0 ? (
        <div className="st-none">{t('stats.top.none')}</div>
      ) : (
        <ol className="st-rank">
          {stats.songs.map((s, i) => (
            <li key={s.songId + i}>
              <div className={'st-rank-row' + (s.albumId ? '' : ' still')} onClick={() => s.albumId && navigate(`/album/${s.albumId}`)}>
                <span className="st-rank-no">{i + 1}</span>
                <Cover src={sized(s.coverUrl, 120)} className="st-rank-cover" fallback={s.title.slice(0, 1)} />
                <span className="st-rank-main">
                  <span className="st-rank-title">{s.title}</span>
                  <span className="st-rank-sub">
                    {s.artist} · {s.album}
                  </span>
                </span>
                <span className="st-rank-value">{t('stats.top.plays', { n: s.plays })}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function TopArtists({ stats, t }: { stats: Stats; t: TranslateFn }) {
  const max = Math.max(1, ...stats.artists.map((a) => a.plays))
  return (
    <section className="st-card">
      <h2 className="st-h">{t('stats.top.artists')}</h2>
      {stats.artists.length === 0 ? (
        <div className="st-none">{t('stats.top.none')}</div>
      ) : (
        <ol className="st-rank">
          {stats.artists.map((a, i) => {
            const body = (
              <>
                <span className="st-rank-no">{i + 1}</span>
                <Cover src={sized(a.imageUrl || a.coverUrl, 120)} className="st-rank-cover round named" style={nameHue(a.name)} fallback={[...a.name][0]} />
                <span className="st-rank-main">
                  <span className="st-rank-title">{a.name}</span>
                  <span className="st-rank-meter">
                    <span style={{ width: `${(a.plays / max) * 100}%` }} />
                  </span>
                </span>
                <span className="st-rank-value">{t('stats.top.plays', { n: a.plays })}</span>
              </>
            )
            return (
              <li key={a.name}>
                {a.id ? (
                  <Link className="st-rank-row" to={`/artist/${a.id}`}>
                    {body}
                  </Link>
                ) : (
                  <div className="st-rank-row still">{body}</div>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

/* ---- the cases --------------------------------------------------------- */

function Looks({ stats, t, num }: { stats: Stats; t: TranslateFn; num: Intl.NumberFormat }) {
  const l = stats.looks
  const any = l.pulls + l.opens + l.booklets + l.inspects + l.obis + l.slipcases > 0
  const items = [
    { icon: <Hand size={18} />, label: t('stats.looks.pulls'), value: l.pulls },
    { icon: <PackageOpen size={18} />, label: t('stats.looks.opens'), value: l.opens },
    { icon: <BookOpen size={18} />, label: t('stats.looks.booklets'), value: l.booklets, sub: t('stats.looks.bookletsSub', { n: l.pages, time: fmtHeard(t, l.bookletSeconds) }) },
    { icon: <Orbit size={18} />, label: t('stats.looks.inspects'), value: l.inspects, sub: t('stats.looks.inspectsSub', { time: fmtHeard(t, l.inspectSeconds) }) },
    { icon: <Tag size={18} />, label: t('stats.looks.obis'), value: l.obis },
    { icon: <Box size={18} />, label: t('stats.looks.slipcases'), value: l.slipcases },
  ]
  return (
    <section className="st-card st-looks">
      <h2 className="st-h">{t('stats.looks.title')}</h2>
      <div className="st-h-sub">{t('stats.looks.sub')}</div>
      {!any ? (
        <div className="st-none">{t('stats.looks.empty')}</div>
      ) : (
        <div className="st-looks-body">
          <div className="st-look-grid">
            {items.map((it) => (
              <div key={it.label} className="st-look">
                <span className="st-look-icon">{it.icon}</span>
                <span className="st-look-value">{num.format(it.value)}</span>
                <span className="st-look-label">{it.label}</span>
                {it.sub && it.value > 0 && <span className="st-look-sub">{it.sub}</span>}
              </div>
            ))}
          </div>
          {stats.handled.length > 0 && (
            <div className="st-handled">
              <div className="st-handled-h">{t('stats.looks.handled')}</div>
              <ol className="st-rank">
                {stats.handled.slice(0, 5).map((a, i) => (
                  <li key={(a.album.id || a.album.name) + i}>
                    <AlbumLink album={a.album} gone={a.gone} className="st-rank-row">
                      <Cover src={sized(a.album.coverUrl, 120)} className="st-rank-cover" fallback={a.album.name.slice(0, 1)} />
                      <span className="st-rank-main">
                        <span className="st-rank-title">{a.album.name}</span>
                        <span className="st-rank-sub">{t('stats.looks.handledRow', { pulls: a.pulls, opens: a.opens, booklets: a.booklets })}</span>
                      </span>
                    </AlbumLink>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/* ---- the dusty shelf --------------------------------------------------- */

function DustySection({ dusty, error, t, locale }: { dusty: DustyShelf | null; error: boolean; t: TranslateFn; locale: string }) {
  const fmt = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric' })
  const pct = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 })
  const now = Date.now()
  return (
    <section className="st-card st-dusty">
      <div className="st-dusty-head">
        <div>
          <h2 className="st-h">{t('stats.dusty.title')}</h2>
          <div className="st-h-sub">{t('stats.dusty.sub')}</div>
        </div>
        {dusty && dusty.total > 0 && (
          <div className="st-coverage">
            <span className="st-coverage-ring" style={{ ['--p' as string]: dusty.coverage }} />
            {t('stats.dusty.coverage', { pct: pct.format(dusty.coverage) })}
          </div>
        )}
      </div>
      {error && !dusty ? (
        <div className="st-none">{t('stats.dusty.error')}</div>
      ) : (
        <div className="st-dusty-grid">
          {dusty?.albums.map((d, i) => {
            const days = d.since ? Math.floor((now - Date.parse(d.since)) / DAY) : undefined
            const dust = days === undefined ? 1 : Math.min(1, days / 365)
            return (
              <motion.div
                key={d.album.id}
                className="st-dust"
                style={{ ['--dust' as string]: dust }}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 18) * 0.025 }}
              >
                <AlbumLink album={d.album} className="st-dust-art">
                  <Cover src={sized(d.album.coverUrl, 300)} className="st-dust-cover" fallback={d.album.name.slice(0, 1)} />
                  <span className="st-dust-layer" />
                </AlbumLink>
                <button
                  className="st-dust-play"
                  aria-label={t('stats.dusty.play')}
                  title={t('stats.dusty.play')}
                  onClick={() => void playAlbum(d.album.id, { source: 'stats' })}
                >
                  <Play size={16} fill="currentColor" />
                </button>
                <div className="st-dust-name">{d.album.name}</div>
                <div className="st-dust-meta">
                  {days !== undefined && days >= 1 ? t('stats.dusty.days', { n: days }) : d.lastPlayed ? t('stats.dusty.today') : t('stats.dusty.fresh')}
                </div>
                <div className="st-dust-when">
                  {d.lastPlayed
                    ? t('stats.dusty.lastPlayed', { date: fmt.format(new Date(d.lastPlayed)) })
                    : d.since
                      ? t('stats.dusty.added', { date: fmt.format(new Date(d.since)) })
                      : t('stats.dusty.unknown')}
                </div>
              </motion.div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/* ---- the latest plays -------------------------------------------------- */

function Recent({ stats, t, locale }: { stats: Stats; t: TranslateFn; locale: string }) {
  const fmt = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const current = usePlayer((s) => s.current()?.id)
  return (
    <section className="st-card">
      <h2 className="st-h">{t('stats.recent.title')}</h2>
      <div className="st-recent">
        {stats.recent.map((p) => (
          <AlbumLink key={p.id} album={{ id: p.albumId } as Album} gone={!p.albumId} className={'st-recent-row' + (p.songId === current ? ' now' : '')}>
            <Cover src={sized(p.coverUrl, 120)} className="st-rank-cover" fallback={p.title.slice(0, 1)} />
            <span className="st-rank-main">
              <span className="st-rank-title">{p.title}</span>
              <span className="st-rank-sub">
                {p.artist} · {p.album}
              </span>
            </span>
            <span className={'st-recent-tag' + (p.completed ? ' done' : !p.counted ? ' skip' : '')}>
              {p.completed ? (
                t('stats.recent.finished')
              ) : !p.counted ? (
                <>
                  <SkipForward size={12} /> {t('stats.recent.skipped')}
                </>
              ) : (
                t('stats.recent.heard', { time: fmtHeard(t, p.listened) })
              )}
            </span>
            <span className="st-recent-when">{fmt.format(new Date(p.startedAt))}</span>
          </AlbumLink>
        ))}
      </div>
    </section>
  )
}
