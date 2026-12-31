import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { AudioLines, Check, RotateCcw, Search, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { useFrame, useLyricState, wordProgress } from '../core/hooks'
import { engine, type KaraokeMode } from '../core/engine'
import type { LyricLine } from '../core/types'
import { LineText } from '../components/LineText'
import { AmbientBg } from '../visual/AmbientBg'
import { backdropPhotos, PhotoBackdrop } from '../visual/PhotoBackdrop'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { useStore } from '../core/store'
import { useT } from '../../i18n'
import { api, type Song } from '../../api/client'
import { usePlayer } from '../../store/player'
import { useUI } from '../../store/ui'
import { albumCache } from '../../lib/cache'
import { fmtTime } from '../../lib/format'
import { isTitledAccompaniment, sortAccompanimentCandidates } from '../../lib/accompaniment'
import { syncSongKinds } from '../../lib/songKind'
import { useFitPhrase } from './cue'
import { ktvBreak } from './ktvBreak'
import { sungColor } from './ktvColor'
import { sweepEdge, type Fragment } from './sweep'
import './ktv.css'
import { Tr } from '../components/Tr'
import { Range } from '../../components/Range'

const AGENT_COLORS = { v1: '#2aa7ff', v2: '#ff4f9a', both: '#35e08b' }

function KtvRow({
  line,
  prevEnd,
  side,
  color,
  showTr,
  showRoman,
  pangu,
}: {
  line?: LyricLine
  prevEnd: number
  side: 'a' | 'b'
  color: string
  showTr: boolean
  showRoman: boolean
  pangu: boolean
}) {
  const t = useT()
  const base = useRef<HTMLDivElement>(null)
  const stack = useRef<HTMLDivElement>(null)
  const dots = useRef<HTMLDivElement>(null)
  const positions = useRef<Fragment[][]>([])
  const lastTime = useRef(NaN)

  // Cache the wrapped word fragments in percentages. The entrance transform
  // scales the base and its words alike, and never changes the sweep path.
  useLayoutEffect(() => {
    const el = base.current
    if (!el) return
    const measure = () => {
      const box = el.getBoundingClientRect()
      if (!box.width || !box.height) return
      lastTime.current = NaN
      const rows = Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight))
      stack.current?.classList.toggle('wrapped', rows > 1)
      const halfRow = (parseFloat(getComputedStyle(el).lineHeight) / el.offsetHeight) * 50
      positions.current = Array.from(el.querySelectorAll<HTMLElement>('[data-w]'), (word) =>
        Array.from(word.getClientRects(), (r) => {
          const center = ((r.top + r.height / 2 - box.top) / box.height) * 100
          return {
            x: ((r.left - box.left) / box.width) * 100,
            width: (r.width / box.width) * 100,
            top: center - halfRow,
            bottom: center + halfRow,
          }
        }),
      )
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    document.fonts.addEventListener('loadingdone', measure)
    return () => {
      ro.disconnect()
      document.fonts.removeEventListener('loadingdone', measure)
    }
  }, [line, pangu])

  useFrame(({ t }) => {
    const el = stack.current
    if (!line || !el || lastTime.current === t) return
    lastTime.current = t
    const words = line.words
    let hop = 0
    let edge
    for (let i = 0; i < words.length; i++) {
      const progress = wordProgress(words[i], t)
      if (progress === 0) break
      if (progress < 1) hop = 4 * progress * (1 - progress)
      if (progress < 1 || !words[i + 1] || t <= words[i + 1].start) {
        edge = sweepEdge(positions.current[i] ?? [], progress)
        break
      }
    }
    const done = t >= (words.at(-1)?.end ?? line.end)
    el.classList.toggle('done', done)
    el.classList.toggle('partial', !!edge && !done)
    if (edge && !done) {
      el.style.setProperty('--sweep', `${edge.x}%`)
      el.style.setProperty('--row-top', `${edge.top}%`)
      el.style.setProperty('--row-end', `${edge.bottom}%`)
      el.style.setProperty('--hop', hop.toFixed(3))
    }
    el.classList.toggle('singing', t >= line.start && t < line.end)
    el.classList.toggle('sweeping', hop > 0)
    // countdown dots before the line, if preceded by a long gap
    if (dots.current) {
      const gap = line.start - prevEnd
      const left = line.start - t
      const n = gap > 2.5 && left > 0 && left < 3.2 ? Math.ceil(left / 0.8) : 0
      if (dots.current.dataset.n !== String(n)) dots.current.dataset.n = String(n)
    }
  })

  if (!line) return <div className={`ktv-row ${side}`} />
  const singer =
    line.agent === 'v2'
      ? t('lyrics.lumina.ktv.singerFemale')
      : line.agent === 'both'
        ? t('lyrics.lumina.ktv.singerBoth')
        : line.agent === 'v1'
          ? t('lyrics.lumina.ktv.singerMale')
          : ''
  return (
    <div className={`ktv-row ${side}`} style={{ '--fillc': color } as CSSProperties} onClick={() => seekToLine(line)}>
      {line.background && (
        <div className="ktv-bgv">
          <span className="ktv-bgv-tag">{t('lyrics.lumina.ktv.bgVocalTag')}</span>
          <LineText words={line.background.words} pangu={pangu} />
        </div>
      )}
      <div className="ktv-line-wrap">
        <div className="ktv-dots" ref={dots}>
          <i />
          <i />
          <i />
          <i />
        </div>
        {singer && <span className="ktv-singer">{singer}</span>}
        <div className="ktv-stack" ref={stack}>
          <div className="ktv-base" ref={base}>
            <LineText sync={false} words={line.words} text={line.text} pangu={pangu} />
          </div>
          <div className="ktv-fill" aria-hidden>
            <LineText sync={false} words={line.words} text={line.text} pangu={pangu} />
          </div>
          {line.wordTimed && <span className="ktv-comet" aria-hidden />}
        </div>
      </div>
      {showRoman && line.romanization && <div className="ktv-roman lyr-roman">{line.romanization}</div>}
      {showTr && line.translation && <Tr className="ktv-tr">{line.translation}</Tr>}
    </div>
  )
}

function KtvAccompanimentPopover({
  song,
  karaoke,
  ktvMode,
  onSelectMode,
  onClose,
}: {
  song: Song
  karaoke: boolean
  ktvMode: KaraokeMode
  onSelectMode: (mode: KaraokeMode) => void
  onClose: () => void
}) {
  const t = useT()
  const canEdit = useUI((s) => s.me?.canEdit ?? false)
  const acc = usePlayer((s) => s.accompaniment)
  const toast = useStore((s) => s.toast)
  const [albumTracks, setAlbumTracks] = useState<Song[] | null>(null)
  const [query, setQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Song[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const savedOffset = acc?.found ? acc.offsetMs : 0
  const [offsetDraft, setOffsetDraft] = useState(savedOffset)
  const popRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setOffsetDraft(savedOffset)
  }, [savedOffset, song.id])

  // Restore saved offset on unmount if user previewed without saving
  useEffect(
    () => () => {
      const cur = usePlayer.getState().accompaniment
      engine.setAccompanimentOffset((cur?.found ? cur.offsetMs : 0) / 1000)
    },
    [],
  )

  // Close on Escape (capture phase so NowPlaying does not collapse) or outside click
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      if (popRef.current?.contains(target) || target.closest('.ktv-src-btn')) return
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [onClose])

  // Load same-album tracks when opened by an editor
  useEffect(() => {
    if (!canEdit || !song.albumId) return
    const ctrl = new AbortController()
    api
      .album(song.albumId, ctrl.signal)
      .then((d) => {
        if (ctrl.signal.aborted) return
        setAlbumTracks(d.discs.flatMap((disc) => disc.tracks))
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setAlbumTracks([])
      })
    return () => ctrl.abort()
  }, [canEdit, song.albumId])

  // Debounced search across the Navidrome library
  useEffect(() => {
    if (!canEdit) return
    const q = query.trim()
    if (!q) {
      setSearchResults(null)
      setSearching(false)
      return
    }
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => {
      setSearching(true)
      api
        .search(q, ctrl.signal)
        .then((r) => {
          if (!ctrl.signal.aborted) setSearchResults(r.songs.filter((s) => s.id !== song.id))
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setSearchResults([])
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setSearching(false)
        })
    }, 240)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [canEdit, query, song.id])

  const candidates = useMemo(
    () => (albumTracks ? sortAccompanimentCandidates(albumTracks, song) : []),
    [albumTracks, song],
  )

  const linkedId = acc?.found ? acc.accompanimentSongId : undefined
  const linkedSong = acc?.accompaniment ?? albumTracks?.find((t) => t.id === linkedId)

  const pickTrack = async (candidate: Song) => {
    if (busyId) return
    setBusyId(candidate.id)
    try {
      const p = await api.saveAccompaniment(song.id, { accompanimentSongId: candidate.id, offsetMs: 0 })
      usePlayer.getState().setAccompanimentPayload(p)
      void syncSongKinds(p.kinds)
      albumCache.delete(song.albumId)
      if (candidate.albumId) albumCache.delete(candidate.albumId)
      onSelectMode('track')
      toast(t('lyrics.lumina.ktv.toastMarked', { title: candidate.title }))
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  const clearTrack = async () => {
    if (busyId) return
    setBusyId('__clear__')
    try {
      const { kinds } = await api.deleteAccompaniment(song.id)
      void syncSongKinds(kinds)
      usePlayer.getState().setAccompanimentPayload({ found: false, offsetMs: 0 })
      albumCache.delete(song.albumId)
      toast(t('lyrics.lumina.ktv.toastCleared'))
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  const previewOffset = (ms: number) => {
    const clamped = Math.max(-5000, Math.min(5000, Math.round(ms)))
    setOffsetDraft(clamped)
    engine.setAccompanimentOffset(clamped / 1000)
  }

  const saveOffset = async () => {
    if (!linkedId || busyId) return
    setBusyId('__offset__')
    try {
      const p = await api.saveAccompaniment(song.id, { accompanimentSongId: linkedId, offsetMs: offsetDraft })
      usePlayer.getState().setAccompanimentPayload(p)
      albumCache.delete(song.albumId)
      toast(t('lyrics.lumina.ktv.toastOffsetSaved', { offset: `${offsetDraft > 0 ? '+' : ''}${offsetDraft}` }))
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  const list = query.trim() ? (searchResults ?? []) : candidates

  return (
    <div className="ktv-acc-pop" ref={popRef} onWheel={(e) => e.stopPropagation()}>
      <div className="ktv-acc-head">
        <span>{t('lyrics.lumina.ktv.accompanimentModeTitle')}</span>
        <button className="ktv-acc-close" onClick={onClose} aria-label={t('common.actions.close')}>
          <X size={15} />
        </button>
      </div>

      <div className="ktv-acc-modes">
        <button
          className={'ktv-acc-mode' + (ktvMode === 'algorithm' ? ' on' : '')}
          onClick={() => {
            onSelectMode('algorithm')
            if (karaoke) toast(t('lyrics.lumina.ktv.toastAlgorithm'))
          }}
        >
          <span className="ktv-acc-mode-title">{t('lyrics.lumina.ktv.algorithmTitle')}</span>
          <small>{t('lyrics.lumina.ktv.algorithmDesc')}</small>
        </button>
        <button
          className={'ktv-acc-mode' + (ktvMode === 'track' ? ' on' : '')}
          onClick={() => {
            onSelectMode('track')
            if (karaoke) {
              if (linkedId) toast(t('lyrics.lumina.ktv.toastTrack', { title: linkedSong?.title ?? t('lyrics.lumina.ktv.linkedTrackFallback') }))
              else toast(t('lyrics.lumina.ktv.toastNoTrackFallback'))
            }
          }}
        >
          <span className="ktv-acc-mode-title">{t('lyrics.lumina.ktv.trackTitle')}</span>
          <small>{linkedId ? (linkedSong?.title ?? t('lyrics.lumina.ktv.trackFallbackLabel')) : t('lyrics.lumina.ktv.trackEmptyDesc')}</small>
        </button>
      </div>

      {linkedId && (
        <div className="ktv-acc-linked">
          <div className="ktv-acc-linked-row">
            <AudioLines size={15} className="ktv-acc-ic" />
            <div className="ktv-acc-linked-meta">
              <div className="ktv-acc-linked-title">{linkedSong?.title ?? linkedId}</div>
              {linkedSong && (
                <div className="ktv-acc-linked-sub">
                  {linkedSong.artist}
                  {linkedSong.duration > 0 && ` · ${fmtTime(linkedSong.duration)}`}
                </div>
              )}
            </div>
            {canEdit && (
              <button
                className="ktv-acc-unlink"
                onClick={() => void clearTrack()}
                disabled={busyId !== null}
                title={t('lyrics.lumina.ktv.unlinkTitle')}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
          {canEdit && (
            <div className="ktv-acc-offset">
              <div className="ktv-acc-offset-top">
                <span>{t('lyrics.lumina.ktv.syncOffset')}</span>
                <span className="ktv-acc-offset-val">
                  {offsetDraft > 0 ? '+' : ''}
                  {offsetDraft}ms
                </span>
              </div>
              <Range
                min={-3000}
                max={3000}
                step={10}
                value={offsetDraft}
                onChange={previewOffset}
              />
              <div className="ktv-acc-offset-btns">
                {[-100, -20, 20, 100].map((d) => (
                  <button key={d} onClick={() => previewOffset(offsetDraft + d)}>
                    {d > 0 ? '+' : ''}
                    {d}
                  </button>
                ))}
                <button onClick={() => previewOffset(0)} title={t('lyrics.panel.resetZero')}>
                  <RotateCcw size={12} />
                </button>
                <button
                  className="save"
                  disabled={busyId !== null || offsetDraft === savedOffset}
                  onClick={() => void saveOffset()}
                >
                  {t('common.actions.save')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {canEdit ? (
        <div className="ktv-acc-picker">
          <div className="ktv-acc-search">
            <Search size={14} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('lyrics.lumina.ktv.searchPlaceholder')}
            />
            {query && (
              <button className="ktv-acc-clear-q" onClick={() => setQuery('')} aria-label={t('lyrics.lumina.ktv.clearSearch')}>
                <X size={13} />
              </button>
            )}
          </div>
          <div className="ktv-acc-subhead">
            {query.trim()
              ? searching
                ? t('lyrics.lumina.ktv.searching')
                : t('lyrics.lumina.ktv.searchResults', { count: list.length })
              : t('lyrics.lumina.ktv.sameAlbumTracks')}
          </div>
          <div className="ktv-acc-list">
            {!query.trim() && albumTracks === null && <div className="ktv-acc-empty">{t('lyrics.lumina.ktv.loadingAlbumTracks')}</div>}
            {list.length === 0 && (query.trim() ? !searching : albumTracks !== null) && (
              <div className="ktv-acc-empty">
                {query.trim() ? t('lyrics.lumina.ktv.noSearchResults') : t('lyrics.lumina.ktv.noOtherAlbumTracks')}
              </div>
            )}
            {list.map((tr) => {
              const active = tr.id === linkedId
              const likely = isTitledAccompaniment(tr)
              return (
                <button
                  key={tr.id}
                  className={'ktv-acc-item' + (active ? ' on' : '')}
                  disabled={busyId !== null}
                  onClick={() => void pickTrack(tr)}
                >
                  <span className="ktv-acc-item-main">
                    <span className="ktv-acc-item-title">{tr.title}</span>
                    <span className="ktv-acc-item-sub">
                      {tr.artist}
                      {query.trim() && tr.album ? ` · ${tr.album}` : ''}
                    </span>
                  </span>
                  {active ? (
                    <span className="ktv-acc-tag active">
                      <Check size={11} /> {t('lyrics.lumina.ktv.marked')}
                    </span>
                  ) : (
                    likely && <span className="ktv-acc-tag rec">{t('lyrics.lumina.ktv.likelyAccompaniment')}</span>
                  )}
                  <span className="ktv-acc-item-dur">{fmtTime(tr.duration)}</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        !linkedId && <div className="ktv-acc-empty">{t('lyrics.lumina.ktv.editorOnlyHint')}</div>
      )}
    </div>
  )
}

export default function KTVStyle({ track, lyrics, palette, settings }: StyleProps) {
  const t = useT()
  const photos = backdropPhotos(track, settings.bgMode)
  const st = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const song = usePlayer((s) => s.queue[s.index])
  const acc = usePlayer((s) => s.accompaniment)
  const accStatus = usePlayer((s) => s.accompanimentStatus)
  const setSetting = useStore((s) => s.setSetting)
  const toast = useStore((s) => s.toast)

  const [karaoke, setKaraoke] = useState(engine.karaoke)
  const [accLoading, setAccLoading] = useState(engine.accompanimentLoading)
  const [accError, setAccError] = useState(engine.accompanimentError)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [showTitle, setShowTitle] = useState(() => engine.time < Math.min((lines[0]?.start ?? 6) - 3.4, 9))
  const [pause, setPause] = useState(() => ktvBreak(lines, engine.time))
  const prevErrRef = useRef(false)

  const ktvMode = settings.ktvMode
  const hasLinkedTrack = !!(acc?.found && acc.accompanimentSongId)
  const usingTrack = ktvMode === 'track' && hasLinkedTrack && !accError

  useEffect(() => {
    if (song && accStatus === 'idle') void usePlayer.getState().reloadAccompaniment()
  }, [song, accStatus])

  useEffect(() => {
    return engine.subscribeKaraoke(() => {
      setKaraoke(engine.karaoke)
      setAccLoading(engine.accompanimentLoading)
      setAccError(engine.accompanimentError)
      if (engine.accompanimentError && !prevErrRef.current && engine.karaoke) {
        toast(t('lyrics.lumina.ktv.toastLoadFailed'))
      }
      prevErrRef.current = engine.accompanimentError
    })
  }, [toast, t])

  useFrame((f) => {
    const first = lines[0]?.start ?? 6
    const want = f.t < Math.min(first - 3.4, 9) && f.t >= 0
    if (want !== showTitle) setShowTitle(want)
    const now = ktvBreak(lines, f.t)
    if (now !== pause) setPause(now)
  })

  useEffect(() => () => engine.setKaraoke(false), [])

  let baseIdx = st.index < 0 ? 0 : st.gap && pause === 'sing' ? st.index + 1 : st.index
  if (baseIdx >= lines.length) baseIdx = lines.length - 1
  const evenIdx = baseIdx % 2 === 0 ? baseIdx : baseIdx + 1
  const oddIdx = baseIdx % 2 === 1 ? baseIdx : baseIdx + 1
  const colorOf = (l?: LyricLine) => {
    const own = l && (l.agent === 'v2' || l.agent === 'both') ? AGENT_COLORS[l.agent] : undefined
    return sungColor(own ?? settings.accent ?? AGENT_COLORS.v1)
  }
  const rowA = lines[evenIdx]
  const rowB = lines[oddIdx]
  const duet = useFitPhrase(lines[baseIdx], settings)

  const srcLabel = usingTrack
    ? accLoading
      ? t('lyrics.lumina.ktv.srcLoading')
      : t('lyrics.lumina.ktv.srcTrack')
    : t('lyrics.lumina.ktv.algorithmTitle')

  return (
    <div className="st-ktv">
      {photos ? (
        <PhotoBackdrop photos={photos === 'wait' ? [] : photos} still={settings.intensity === 0} />
      ) : settings.bgMode === 'solid' ? (
        <div className="ktv-solid" />
      ) : track.cover && settings.bgMode !== 'palette' ? (
        <div className="ktv-bg" style={{ backgroundImage: `url(${track.cover})` }} />
      ) : (
        <AmbientBg palette={palette} intensity={settings.intensity} meshMix={1} />
      )}
      <div className="ktv-bokeh">
        {Array.from({ length: 14 }, (_, i) => (
          <i
            key={i}
            style={
              {
                '--x': `${(i * 37) % 100}%`,
                '--s': `${40 + ((i * 53) % 120)}px`,
                '--d': `${14 + ((i * 7) % 12)}s`,
                '--dl': `${-i * 1.7}s`,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div className="ktv-shade" style={{ opacity: 0.4 + settings.bgDim }} />

      <div className="ktv-top">
        <div className="ktv-chip">
          <b>KTV</b> {track.title}
        </div>
        <div className="ktv-controls">
          <button
            className={'ktv-src-btn' + (usingTrack ? ' track' : '') + (pickerOpen ? ' open' : '')}
            onClick={() => setPickerOpen((o) => !o)}
            title={t('lyrics.lumina.ktv.srcBtnTitle')}
          >
            {usingTrack ? <AudioLines size={14} /> : <SlidersHorizontal size={14} />}
            <span>{srcLabel}</span>
          </button>
          <button
            className={'ktv-mode' + (karaoke ? ' on' : '')}
            onClick={() => {
              const n = !karaoke
              engine.setKaraoke(n)
              setKaraoke(n)
              if (n) {
                if (usingTrack) {
                  toast(t('lyrics.lumina.ktv.toastKaraokeTrack', { title: acc?.accompaniment?.title ?? t('lyrics.lumina.ktv.linkedTrackFallback') }))
                } else {
                  toast(t('lyrics.lumina.ktv.toastKaraokeAlgo'))
                }
              } else {
                toast(t('lyrics.lumina.ktv.toastOriginal'))
              }
            }}
          >
            <span>{t('lyrics.lumina.ktv.originalVocal')}</span>
            <span>{t('lyrics.lumina.ktv.karaokeVocal')}</span>
          </button>
          {pickerOpen && song && (
            <KtvAccompanimentPopover
              song={song}
              karaoke={karaoke}
              ktvMode={ktvMode}
              onSelectMode={(m) => setSetting('ktvMode', m)}
              onClose={() => setPickerOpen(false)}
            />
          )}
        </div>
      </div>

      <div className={'ktv-title' + (showTitle && lines.length ? ' show' : '')}>
        <div className="ktv-title-main" data-text={track.title}>
          {track.title}
        </div>
        {track.altTitle && <div className="ktv-title-sub">{track.altTitle}</div>}
        <div className="ktv-title-sub">{t('lyrics.lumina.ktv.artistPrefix', { artist: track.artist })}</div>
        {track.album && <div className="ktv-title-sub small">{t('lyrics.lumina.ktv.albumPrefix', { album: track.album })}</div>}
      </div>

      {!lines.length ? (
        <NoLyrics track={track} />
      ) : (
        <div className={'ktv-rows' + (showTitle || pause === 'rest' ? ' hide' : '')}>
          <div className="ktv-duet" ref={duet}>
            <KtvRow
              key={'a' + evenIdx}
              line={rowA}
              prevEnd={lines[evenIdx - 1]?.end ?? 0}
              side="a"
              color={colorOf(rowA)}
              showTr={settings.showTranslation}
              showRoman={settings.showRoman}
              pangu={settings.pangu}
            />
            <KtvRow
              key={'b' + oddIdx}
              line={rowB}
              prevEnd={lines[oddIdx - 1]?.end ?? 0}
              side="b"
              color={colorOf(rowB)}
              showTr={settings.showTranslation}
              showRoman={settings.showRoman}
              pangu={settings.pangu}
            />
          </div>
        </div>
      )}
    </div>
  )
}
