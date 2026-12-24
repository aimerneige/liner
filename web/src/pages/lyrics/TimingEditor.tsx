import { Check, ChevronsLeft, ChevronsRight, Pause, Play, Plus, Redo2, Repeat1, Trash2, Undo2, ZoomIn, ZoomOut } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { api, type LyricsPayload, type Song } from '../../api/client'
import { engine } from '../../audio/engine'
import { playAlbum } from '../../components/AlbumCard'
import { confirmDialog } from '../../components/ConfirmDialog'
import { Select } from '../../components/Select'
import { useT } from '../../i18n'
import { useStore as useLumina } from '../../lumina/core/store'
import {
  blankLine, dropWords, fillTimes, guessWords, lineAt, lineEnd, lineTokens, mergeLines, moveLine, readTime, readTiming, setLineEnd, setText,
  shiftLines, showTime, splitLine, tapEnd, tapLine, tapWord, untimed, writeTiming, type Scope, type TimedLine,
} from '../../lyrics/timing'
import { songPeaks } from '../../lyrics/waveform'
import { usePlayer } from '../../store/player'
import { toast } from '../../store/ui'
import { Timeline, ZOOMS } from './Timeline'
import './timing.css'
import { Disclosure } from '../../components/Disclosure'

/** `sel` may be past the last line: everything is tapped */
interface Snap { lines: TimedLine[]; sel: number; word: number }
interface State extends Snap { past: Snap[]; future: Snap[]; key?: string }
type Action =
  | { type: 'change'; lines: TimedLine[]; sel?: number; word?: number; key?: string }
  | { type: 'select'; sel: number; word?: number }
  | { type: 'undo' | 'redo' }
  | { type: 'reset'; lines: TimedLine[] }

const HISTORY = 300
const snap = ({ lines, sel, word }: Snap): Snap => ({ lines, sel, word })

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'change': {
      const next = { lines: a.lines, sel: a.sel ?? s.sel, word: a.word ?? (a.sel === undefined ? s.word : 0), key: a.key, future: [] }
      return { ...next, past: a.key && a.key === s.key ? s.past : [...s.past.slice(-HISTORY), snap(s)] }
    }
    case 'select':
      return { ...s, sel: Math.max(0, Math.min(s.lines.length, a.sel)), word: a.word ?? 0, key: undefined }
    case 'undo': {
      const to = s.past.at(-1)
      return to ? { ...to, past: s.past.slice(0, -1), future: [snap(s), ...s.future] } : s
    }
    case 'redo': {
      const [to, ...rest] = s.future
      return to ? { ...to, past: [...s.past, snap(s)], future: rest } : s
    }
    case 'reset':
      return { lines: a.lines, sel: Math.min(s.sel, a.lines.length), word: 0, past: [], future: [] }
  }
}

const RATES = ['0.5', '0.75', '1'] as const
const isCurrent = (id: string) => usePlayer.getState().current()?.id === id

/** what is heard right now, in seconds of the file */
const heardAt = () => Math.max(0, engine.mediaTime - (engine.audio.paused ? 0 : engine.latency))

/**
 * Times the lyric to the song: tapped along line by line or word by word, then
 * put right on the waveform or as numbers. Translations and romaji go with their lines.
 */
export function TimingEditor({ song, payload, onSaved, onUnsaved }: {
  song: Song
  payload: LyricsPayload
  onSaved: (p: LyricsPayload, keep?: boolean) => void
  onUnsaved: (unsaved: boolean) => void
}) {
  const t = useT()
  const [state, dispatch] = useReducer(reduce, undefined, () => {
    const lines = readTiming(payload, song.duration, useLumina.getState().settings.offsets[song.id])
    return { lines, sel: 0, word: 0, past: [], future: [] } as State
  })
  const { lines, sel, word } = state
  const [saved, setSaved] = useState(lines)
  const [mode, setMode] = useState<'line' | 'word'>('line')
  const [rate, setRate] = useState<(typeof RATES)[number]>('1')
  const [loop, setLoop] = useState(false)
  const [scope, setScope] = useState<Scope>('line')
  const [zoom, setZoom] = useState(2)
  const [singing, setSinging] = useState(-1)
  const [peaks, setPeaks] = useState<Float32Array | null>()
  const [busy, setBusy] = useState(false)
  const current = usePlayer((s) => s.current()?.id === song.id)
  const playing = usePlayer((s) => s.playing) && current
  const dirty = lines !== saved
  const missing = useMemo(() => untimed(lines), [lines])
  const box = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const clock = useRef<HTMLSpanElement>(null)
  /** the text to put the caret in once it is there */
  const focus = useRef<{ id: number; at: number }>(undefined)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => onUnsaved(dirty), [dirty])

  useEffect(() => {
    let gone = false
    songPeaks(song).then(
      (p) => gone || setPeaks(p),
      (e) => {
        console.warn('[lyrics] no waveform', e)
        if (!gone) setPeaks(null)
      },
    )
    return () => void (gone = true)
  }, [song])

  const now = () => (isCurrent(song.id) ? heardAt() : 0)
  const change = (next: TimedLine[] | undefined, more: { sel?: number; word?: number; key?: string } = {}) => next && dispatch({ type: 'change', lines: next, ...more })
  const select = (i: number, w?: number) => dispatch({ type: 'select', sel: i, word: w })

  /** plays from there, this song first if another is on */
  const playFrom = async (at: number) => {
    const P = usePlayer.getState()
    if (isCurrent(song.id) && isFinite(engine.audio.duration)) {
      engine.seek(at)
      if (engine.audio.paused) void engine.play()
      return
    }
    if (isCurrent(song.id)) P.toggle()
    else await playAlbum(song.albumId, { from: song })
    if (isCurrent(song.id)) engine.audio.addEventListener('loadedmetadata', () => isCurrent(song.id) && engine.seek(at), { once: true })
  }
  const toggle = () => (isCurrent(song.id) ? usePlayer.getState().toggle() : void playFrom(0))
  const seek = (at: number) => (isCurrent(song.id) && isFinite(engine.audio.duration) ? engine.seek(at) : void playFrom(at))
  const playLine = (i: number) => {
    const start = lines[i]?.start
    if (start !== undefined) void playFrom(start)
  }

  const following = (i: number) => {
    do i++
    while (i < lines.length && !lines[i].text.trim())
    return i
  }
  const tap = () => {
    // a tap says where the song is, so it has to be this one, playing
    if (!playing || !lines[sel]) return
    if (mode === 'line') return change(tapLine(lines, sel, now()), { sel: following(sel) })
    const count = lineTokens(lines[sel]).length
    if (!count) return select(following(sel))
    change(tapWord(lines, sel, word, now()), word + 1 < count ? { word: word + 1 } : { sel: following(sel) })
  }
  const endHere = () => playing && change(tapEnd(lines, now()))
  const nudge = (d: number) => change(shiftLines(lines, sel, scope, d), { key: undefined })

  const insert = (i: number) => {
    const line = blankLine(payload.translations?.length ?? 0)
    focus.current = { id: line.id, at: 0 }
    change([...lines.slice(0, i + 1), line, ...lines.slice(i + 1)], { sel: i + 1 })
  }
  const remove = (i: number) => change(lines.filter((_, j) => j !== i), { sel: Math.min(sel > i ? sel - 1 : sel, lines.length - 1) })
  const split = (i: number, at: number) => {
    const next = splitLine(lines, i, at)
    focus.current = { id: next[i + 1].id, at: 0 }
    change(next, { sel: i + 1 })
  }
  const merge = (i: number) => {
    if (!i) return
    const next = mergeLines(lines, i)
    focus.current = { id: lines[i - 1].id, at: next[i - 1].text.length - lines[i].text.length }
    change(next, { sel: i - 1 })
  }

  const save = async () => {
    if (busy || !dirty || !lines.some((l) => l.text.trim())) return
    if (missing && !(await confirmDialog(t('lyrics.timing.fillConfirm', { count: missing }), { confirmLabel: t('common.actions.save') }))) return
    setBusy(true)
    try {
      const p = await api.saveLyrics(song.id, {
        ...writeTiming(fillTimes(lines.filter((l) => l.text.trim()), song.duration), payload, song.duration),
        instrumental: payload.instrumental,
        source: payload.stored ? payload.source : payload.source === 'navidrome' ? 'navidrome' : 'manual',
        sourceId: payload.sourceId,
        credits: payload.credits,
      })
      // worked into the times
      useLumina.getState().setOffset(0, song.id)
      const fresh = readTiming(p, song.duration)
      dispatch({ type: 'reset', lines: fresh })
      setSaved(fresh)
      onSaved(p, true)
      toast(t('lyrics.panel.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  // the listeners below are set up once and call what is there now
  const actions = { tap, endHere, nudge, toggle, seek, playLine, select, insert, remove, split, merge, save, change, now, loop, lines, sel, busy }
  const latest = useRef(actions)
  useLayoutEffect(() => void (latest.current = actions))

  // slower playback, for this song and only while it is edited
  useEffect(() => {
    if (!current) return
    const audio = engine.audio
    const apply = () => {
      if (isCurrent(song.id)) audio.playbackRate = Number(rate)
    }
    apply()
    audio.addEventListener('loadstart', apply) // loading resets it
    return () => {
      audio.removeEventListener('loadstart', apply)
      audio.playbackRate = 1
    }
  }, [current, rate, song.id])

  useEffect(() => {
    let before = 0
    return engine.subscribe(() => {
      const { now, lines, sel, loop } = latest.current
      const at = now()
      if (clock.current) clock.current.textContent = showTime(at)
      setSinging(isCurrent(song.id) ? lineAt(lines, at) : -1)
      if (!isCurrent(song.id) || engine.audio.paused || engine.audio.seeking) return void (before = at)
      const start = lines[sel]?.start
      if (loop && start !== undefined && (at > lineEnd(lines, sel)! + 0.3 || at < start - 2)) engine.seek(start - 0.6)
      // stay with this song instead of going on to the next
      const end = engine.audio.duration - 0.25
      if (before < end && at >= end && at - before < 1) engine.pause()
      before = at
    })
  }, [song.id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (usePlayer.getState().nowPlayingOpen || document.querySelector('dialog[open], .confirm-modal') || latest.current.busy) return
      const A = latest.current
      const typing = !!el.closest('input, textarea, [contenteditable]')
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.code === 'KeyS') {
        e.preventDefault()
        // a time being typed counts once its field is left
        if (typing) el.blur()
        setTimeout(() => void latest.current.save())
        return
      }
      if (typing || e.altKey || el.closest('.ui-select[aria-expanded="true"]')) return
      const arrows = !el.closest('.ui-select, [role=slider]')
      const run = (): boolean => {
        if (mod) {
          if (e.code === 'KeyZ') dispatch({ type: e.shiftKey ? 'redo' : 'undo' })
          else if (e.code === 'KeyY') dispatch({ type: 'redo' })
          else return false
          return true
        }
        const seconds = e.shiftKey ? 0.1 : 0.01
        switch (e.code) {
          case 'Space': if (!e.repeat) A.toggle(); return true
          case 'KeyJ': if (!e.repeat) A.tap(); return true
          case 'KeyK': if (!e.repeat) A.endHere(); return true
          case 'KeyR': A.playLine(A.sel); return true
          case 'Comma': A.nudge(-seconds); return true
          case 'Period': A.nudge(seconds); return true
          case 'ArrowUp': if (arrows) A.select(A.sel - 1); return arrows
          case 'ArrowDown': if (arrows) A.select(A.sel + 1); return arrows
          // with Shift these change the song
          case 'ArrowLeft': if (arrows && !e.shiftKey) A.seek(Math.max(0, A.now() - 2)); return arrows && !e.shiftKey
          case 'ArrowRight': if (arrows && !e.shiftKey) A.seek(A.now() + 2); return arrows && !e.shiftKey
        }
        return false
      }
      if (run()) e.preventDefault() // which also keeps the app's own shortcuts out
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // rows scroll below the panel, however tall it is
  const empty = !lines.length
  useEffect(() => {
    if (!panel.current) return
    const size = new ResizeObserver(() => box.current?.style.setProperty('--tm-panel', panel.current!.offsetHeight + 'px'))
    size.observe(panel.current)
    return () => size.disconnect()
  }, [empty])
  const id = lines[sel]?.id
  useEffect(() => {
    if (id !== undefined) box.current?.querySelector(`[data-line="${id}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [id])
  useLayoutEffect(() => {
    const to = focus.current
    if (!to) return
    const input = box.current?.querySelector<HTMLInputElement>(`[data-line="${to.id}"] .tm-text`)
    if (!input) return
    focus.current = undefined
    input.focus({ preventScroll: true })
    input.setSelectionRange(to.at, to.at)
  }, [lines])

  const row = useMemo<RowActions>(() => ({
    select: (i, w) => latest.current.select(i, w),
    play: (i) => {
      latest.current.select(i)
      latest.current.playLine(i)
    },
    text: (i, text) => {
      const { lines } = latest.current
      latest.current.change(lines.map((l, j) => (j === i ? setText(l, text) : l)), { sel: i, key: `text${lines[i].id}` })
    },
    start: (i, at) => {
      const { lines } = latest.current
      latest.current.change(lines.map((l, j) => (j === i ? moveLine(l, at) : l)))
    },
    end: (i, at) => latest.current.change(setLineEnd(latest.current.lines, i, at)),
    insert: (i) => latest.current.insert(i),
    remove: (i) => latest.current.remove(i),
    split: (i, at) => latest.current.split(i, at),
    merge: (i) => latest.current.merge(i),
    go: (i, at) => {
      const to = latest.current.lines[i]
      if (!to) return
      latest.current.select(i)
      box.current?.querySelector<HTMLInputElement>(`[data-line="${to.id}"] .tm-text`)?.focus({ preventScroll: true })
      box.current?.querySelector<HTMLInputElement>(`[data-line="${to.id}"] .tm-text`)?.setSelectionRange(at, at)
    },
  }), [])

  if (empty && !dirty) return <div className="empty">{t('lyrics.editor.noLines')}</div>

  const line = lines[sel]
  const playLabel = t(playing ? 'common.actions.pause' : 'common.actions.play')
  return (
    <div className="tm" ref={box} inert={busy}>
      <div className="tm-panel" ref={panel}
        // buttons leave the keyboard to the shortcuts
        onMouseDown={(e) => {
          if (!(e.target as HTMLElement).closest('button:not(.ui-select)')) return
          e.preventDefault()
          ;(document.activeElement as HTMLElement | null)?.blur()
        }}>
        <div className="tm-tools">
          <button className="btn sm" onClick={toggle} aria-label={playLabel} title={`${playLabel} (Space)`}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
          <span className="tm-clock" ref={clock} />
          <Select className="btn sm ghost" releaseFocus value={rate} aria-label={t('lyrics.timing.speed')} title={t('lyrics.timing.speed')}
            options={RATES.map((r) => ({ value: r, label: `${r}×` }))} onChange={setRate} />
          <button className={'icon-btn sm' + (loop ? ' on' : '')} aria-pressed={loop} aria-label={t('lyrics.timing.loop')} title={t('lyrics.timing.loop')} onClick={() => setLoop(!loop)}>
            <Repeat1 size={16} />
          </button>
          <div className="seg" role="group" aria-label={t('lyrics.timing.mode')} title={t('lyrics.timing.mode')}>
            {(['line', 'word'] as const).map((m) => (
              <button key={m} aria-pressed={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
                {mode === m && <span className="seg-pill" />}
                {t(m === 'line' ? 'lyrics.panel.lineSynced' : 'lyrics.panel.wordSynced')}
              </button>
            ))}
          </div>
          {/* on pointer down: a click comes only once the finger is up again */}
          <button className="btn sm primary tm-tap" disabled={!playing || !line} onPointerDown={tap} onKeyDown={(e) => e.key === 'Enter' && !e.repeat && tap()}>
            {t('lyrics.timing.tapStart')} <kbd>J</kbd>
          </button>
          <button className="btn sm tm-tap" disabled={!playing} onPointerDown={endHere} onKeyDown={(e) => e.key === 'Enter' && !e.repeat && endHere()}>
            {t('lyrics.timing.tapEnd')} <kbd>K</kbd>
          </button>
          <span className="spacer" />
          <button className="icon-btn sm" disabled={!state.past.length} aria-label={t('common.actions.undo')} title={t('common.actions.undo') + ' (Ctrl+Z)'} onClick={() => dispatch({ type: 'undo' })}><Undo2 size={16} /></button>
          <button className="icon-btn sm" disabled={!state.future.length} aria-label={t('lyrics.timing.redo')} title={t('lyrics.timing.redo') + ' (Ctrl+Shift+Z)'} onClick={() => dispatch({ type: 'redo' })}><Redo2 size={16} /></button>
          <button className="icon-btn sm" disabled={!zoom} aria-label={t('lyrics.timing.zoomOut')} title={t('lyrics.timing.zoomOut')} onClick={() => setZoom(zoom - 1)}><ZoomOut size={16} /></button>
          <button className="icon-btn sm" disabled={zoom === ZOOMS.length - 1} aria-label={t('lyrics.timing.zoomIn')} title={t('lyrics.timing.zoomIn')} onClick={() => setZoom(zoom + 1)}><ZoomIn size={16} /></button>
          <button className="btn sm primary" disabled={!dirty || busy} title="Ctrl+S" onClick={() => void save()}>
            {busy ? <span className="spinner" /> : <Check size={15} />} {t('common.actions.save')}
          </button>
        </div>
        <div className="tm-view">
          <Timeline lines={lines} sel={sel} word={mode === 'word' ? word : -1} peaks={peaks ?? undefined} duration={song.duration} zoom={ZOOMS[zoom]} now={now}
            label={t('lyrics.timing.timeline')} onSeek={seek} onSelect={select} onChange={(next, key) => change(next, { key })}
            onZoom={(d) => setZoom((z) => Math.max(0, Math.min(ZOOMS.length - 1, z + d)))} />
          {!peaks && <span className="tm-wave faint">{t(peaks === null ? 'lyrics.timing.noWave' : 'lyrics.timing.loading')}</span>}
        </div>
        <div className="tm-tools">
          <Select<Scope> className="btn sm ghost" releaseFocus value={scope} aria-label={t('lyrics.timing.shift')} title={t('lyrics.timing.shift')}
            options={(['line', 'after', 'all'] as const).map((s) => ({ value: s, label: t(`lyrics.timing.scope.${s}`) }))} onChange={setScope} />
          <div className="tm-nudge" role="group" aria-label={t('lyrics.timing.shift')}>
            {[-0.1, -0.01, 0.01, 0.1].map((d) => (
              <button key={d} className="btn sm ghost" disabled={scope !== 'all' && line?.start === undefined} onClick={() => nudge(d)}>
                {d === -0.1 && <ChevronsLeft size={13} />}{d > 0 ? '+' : '−'}{Math.abs(d)}s{d === 0.1 && <ChevronsRight size={13} />}
              </button>
            ))}
          </div>
          <button className="btn sm ghost" disabled={line?.start === undefined || !line.text.trim()} onClick={() => change(line!.words ? dropWords(lines, sel) : guessWords(lines, sel), { word: 0 })}>
            {t(line?.words ? 'lyrics.timing.drop' : 'lyrics.timing.guess')}
          </button>
          <span className="spacer" />
          {missing > 0 && <span className="faint">{t('lyrics.timing.untimed', { count: missing })}</span>}
          {dirty && <span className="le-dot" role="img" aria-label={t('lyrics.editor.unsaved')} />}
        </div>
      </div>

      <Disclosure className="tm-help faint" summary={t('lyrics.timing.hint')}>
        <dl>
          {([
            ['Space', t('lyrics.lumina.help.space')],
            ['J', t('lyrics.timing.keys.start')],
            ['K', t('lyrics.timing.keys.end')],
            ['R', t('lyrics.editor.seek')],
            ['← →', t('lyrics.timing.keys.skip')],
            ['↑ ↓', t('lyrics.timing.keys.line')],
            [', .', t('lyrics.timing.keys.nudge')],
            ['Enter', t('lyrics.timing.keys.split')],
            ['Backspace', t('lyrics.timing.keys.merge')],
            ['Ctrl + Z', t('common.actions.undo')],
            ['Ctrl + S', t('common.actions.save')],
          ] as const).map(([key, text]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{text}</dd></div>)}
        </dl>
      </Disclosure>

      <ol className="tm-rows">
        {lines.map((l, i) => {
          const before = lines[i - 1]?.start
          return (
            <Row key={l.id} i={i} line={l} end={lineEnd(lines, i)} on={i === sel} word={i === sel && mode === 'word' ? word : -1} singing={i === singing}
              late={l.start !== undefined && before !== undefined && l.start < before} actions={row} />
          )
        })}
      </ol>
      {!lines.length && <button className="btn sm" onClick={() => insert(-1)}><Plus size={14} /> {t('lyrics.timing.insert')}</button>}
    </div>
  )
}

interface RowActions {
  select: (i: number, word?: number) => void
  play: (i: number) => void
  text: (i: number, text: string) => void
  start: (i: number, at: number) => void
  end: (i: number, at: number | undefined) => void
  insert: (i: number) => void
  remove: (i: number) => void
  split: (i: number, at: number) => void
  merge: (i: number) => void
  /** to another line's text, at a position */
  go: (i: number, at: number) => void
}

const Row = memo(function Row({ i, line, end, on, word, singing, late, actions }: {
  i: number
  line: TimedLine
  end?: number
  on: boolean
  /** the word to tap next, -1 for none */
  word: number
  singing: boolean
  /** begins before the line above it */
  late: boolean
  actions: RowActions
}) {
  const t = useT()
  return (
    <li className={'tm-row' + (on ? ' on' : '') + (singing ? ' singing' : '') + (late ? ' late' : '')} data-line={line.id} aria-current={on || undefined}
      onPointerDown={() => !on && actions.select(i)} onFocus={() => !on && actions.select(i)}>
      <button className="icon-btn sm" disabled={line.start === undefined} aria-label={t('lyrics.editor.seek')} title={t('lyrics.editor.seek')} onClick={(e) => {
        e.currentTarget.blur()
        actions.play(i)
      }}>
        <Play size={14} />
      </button>
      <TimeInput value={line.start} label={`${t('lyrics.timing.start')} ${i + 1}`} title={late ? t('lyrics.timing.outOfOrder') : t('lyrics.timing.start')}
        onChange={(at) => at !== undefined && actions.start(i, at)} />
      <TimeInput value={line.words || line.end !== undefined ? end : undefined} hint={end === undefined ? '' : showTime(end)} label={`${t('lyrics.timing.end')} ${i + 1}`} title={t('lyrics.timing.end')}
        disabled={line.start === undefined} onChange={(at) => actions.end(i, at)} />
      <input className="le-cell tm-text" value={line.text} spellCheck={false} aria-label={`${t('lyrics.panel.lyricsLabel')} ${i + 1}`}
        onChange={(e) => actions.text(i, e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          const { selectionStart: at, selectionEnd: to } = e.currentTarget
          if (e.key === 'Enter') actions.split(i, at ?? line.text.length)
          else if (e.key === 'Backspace' && at === 0 && to === 0 && i > 0) actions.merge(i)
          else if (e.key === 'ArrowUp') actions.go(i - 1, at ?? 0)
          else if (e.key === 'ArrowDown') actions.go(i + 1, at ?? 0)
          else if (e.key === 'Escape') return e.currentTarget.blur()
          else return
          e.preventDefault()
        }} />
      <button className="icon-btn sm" aria-label={t('lyrics.timing.insert')} title={t('lyrics.timing.insert')} onClick={() => actions.insert(i)}><Plus size={14} /></button>
      <button className="icon-btn sm" aria-label={t('lyrics.timing.remove')} title={t('lyrics.timing.remove')} onClick={() => actions.remove(i)}><Trash2 size={14} /></button>
      {on && word >= 0 && (
        <div className="tm-words">
          {lineTokens(line).map((w, k) => (
            <button key={k} className={k === word ? 'on' : k < word ? 'done' : ''} aria-pressed={k === word} onClick={(e) => {
              e.currentTarget.blur()
              actions.select(i, k)
            }}>{w}</button>
          ))}
        </div>
      )}
      {line.background && <small className="tm-bg faint">({line.background.text})</small>}
    </li>
  )
})

function TimeInput({ value, hint = '', label, title, disabled, onChange }: {
  value?: number
  /** what applies while it is empty */
  hint?: string
  label: string
  title: string
  disabled?: boolean
  onChange: (at: number | undefined) => void
}) {
  // what is being typed
  const [text, setText] = useState<string>()
  const commit = () => {
    if (text === undefined) return
    setText(undefined)
    const at = readTime(text)
    if (text.trim() === showTime(value) || (text.trim() && at === undefined)) return
    onChange(at)
  }
  return (
    <input className="le-cell tm-time" value={text ?? showTime(value)} placeholder={hint || '–:––'} aria-label={label} title={title} disabled={disabled} inputMode="decimal"
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape') setText(undefined)
      }} />
  )
}
