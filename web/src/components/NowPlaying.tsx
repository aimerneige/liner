// Full-screen player hosting lumina's visual styles. The shell follows
// lumina-lyrics/src/App.tsx (stage, idle-hiding chrome, dock, drawers and
// shortcuts); tracks, lyrics and playback come from Liner's player store.
import { AnimatePresence, motion } from 'motion/react'
import { Music2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { api, sized, streamUrl, type AlbumDetail } from '../api/client'
import { engine } from '../lumina/core/engine'
import { chrome } from '../lumina/core/chrome'
import { resolveFont, resolveTranslationFont } from '../lumina/core/fonts'
import { useCustomFonts } from '../lumina/core/customFonts'
import { songLanguage, textLanguage } from '../lumina/core/songLang'
import { DEFAULT_PALETTE } from '../lumina/core/color'
import { findLineIndex } from '../lumina/core/hooks'
import { currentOffsetMs, useStore } from '../lumina/core/store'
import type { Track } from '../lumina/core/types'
import { Stage } from '../lumina/components/Stage'
import { Controls, toggleFullscreen } from '../lumina/components/Controls'
import { HelpPanel, SettingsPanel, StylePanel } from '../lumina/components/Panels'
import { IHelp } from '../lumina/components/Icons'
import { STYLES, styleById, prefetchStyles } from '../lumina/styles/registry'
import { tapSync } from '../lyrics/load'
import { useAutoLyrics } from '../lyrics/auto'
import { useTranslating } from '../lyrics/translate'
import { usePlayer } from '../store/player'
import { ownersKey, usePhotos } from '../store/photos'
import { toast, useUI } from '../store/ui'
import { markSongKind, songKindLabel } from '../lib/songKind'
import { t as translate, useT } from '../i18n'
import { BookletReader } from './BookletReader'
import { LyricsPanel } from './LyricsPanel'
import { useMobile } from '../lib/mobile'
import { useWakeLock } from '../lib/wakeLock'
import { MobileArtwork, MobileControls } from './MobileControls'
import { MobileSheet } from './MobileSheet'
import { QueuePanel } from './QueuePanel'
import '../lumina/index.css'
import '../lumina/app.css'
import '../lumina/liner.css'
import { confirmDialog } from './ConfirmDialog'
import { hideTooltip } from './TooltipHost'
import { nativeTitle } from '../lib/songTitles'
import { useSecondTitleOf } from './SecondTitle'

export function NowPlaying() {
  const t = useT()
  const song = usePlayer((s) => s.queue[s.index])
  const playing = usePlayer((s) => s.playing)
  const palette = usePlayer((s) => s.palette) ?? DEFAULT_PALETTE
  const lyrics = usePlayer((s) => s.lyrics)
  const status = usePlayer((s) => s.lyricsStatus)
  const payload = usePlayer((s) => s.lyricsPayload)
  const shownTranslation = usePlayer((s) => s.lyricsTranslation)
  const translating = useTranslating(song?.id)
  const previewing = usePlayer((s) => s.previewing)
  const canEdit = useUI((s) => s.me?.canEdit ?? false)
  const accPayload = usePlayer((s) => s.accompaniment)
  // an accompaniment showing the lyrics of the song it is bound to
  const borrowed = !!payload?.borrowedFrom
  const vocalLink = accPayload?.vocalLink
  // a song marked as accompaniment / instrumental has no lyrics to fetch
  const kind = borrowed ? undefined : (payload?.kind ?? (status === 'loading' ? song?.kind : undefined))
  // lyrics can be edited only on the song that owns them
  const lyricsEditable = canEdit && !kind && !borrowed
  // unsaved changes keep the panel open when the next song has no lyrics to edit
  const [lyricsDraft, setLyricsDraft] = useState(false)
  const setShowVocalLyrics = async (on: boolean) => {
    if (!vocalLink) return
    try {
      await api.setAccompanimentShowLyrics(vocalLink.vocalSongId, on)
      const P = usePlayer.getState()
      if (song) P.patchSong(song.id, { vocalShowLyrics: on })
      await Promise.all([P.reloadAccompaniment(), P.reloadLyrics()])
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const settings = useStore((s) => s.settings)
  const panel = useStore((s) => s.panel)
  const set = useStore((s) => s.set)
  const mobile = useMobile()
  const [coverView, setCoverView] = useState(() =>
    mobile && (localStorage.getItem('liner.mobileView') ?? (settings.style === 'apple' ? 'cover' : 'lyrics')) === 'cover',
  )
  const changeView = (cover: boolean) => {
    setCoverView(cover)
    localStorage.setItem('liner.mobileView', cover ? 'cover' : 'lyrics')
  }
  const lookingUp = useAutoLyrics(!(mobile && coverView) && panel !== 'lyrics')
  useWakeLock(playing)
  // the cassette deck's sound, for as long as the deck is what plays here
  const taped = settings.style === 'tape' && settings.tapeSound
  useEffect(() => {
    engine.setTape(taped)
    return () => engine.setTape(false)
  }, [taped])
  const [idle, setIdle] = useState(false)
  const idleTimer = useRef(0)
  const [album, setAlbum] = useState<AlbumDetail | undefined>()
  const [bookletOpen, setBookletOpen] = useState(false)
  const bookletOpenRef = useRef(false)
  // the tap sync toast, and the offset before the first of a run of taps
  const tapRef = useRef({ toast: 0, songId: '', before: 0 })
  bookletOpenRef.current = bookletOpen

  useEffect(() => {
    const albumId = song?.albumId
    if (!albumId) {
      setAlbum(undefined)
      return
    }
    const ctrl = new AbortController()
    api
      .album(albumId, ctrl.signal)
      .then((d) => {
        if (!ctrl.signal.aborted) setAlbum(d)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setAlbum(undefined)
      })
    return () => ctrl.abort()
  }, [song?.albumId])

  // backdrop photos: the album's, else its artists'; asked once the album's
  // artists are known, so a song does not load them twice
  const albumReady = !song?.albumId || album?.id === song.albumId
  const owners = useMemo(
    () =>
      song && albumReady
        ? {
            albumId: song.albumId || undefined,
            artistIds: [
              ...new Set([song.artistId, ...(album?.artists ?? []).map((a) => a.id)].filter((x): x is string => !!x)),
            ],
          }
        : undefined,
    [song, albumReady, album],
  )
  const photoKey = owners ? ownersKey(owners) : ''
  useEffect(() => {
    if (owners) usePhotos.getState().load(owners)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoKey])
  const loadedPhotos = usePhotos((s) => (s.key === photoKey && photoKey ? s.photos : undefined))
  const photos = useMemo(
    () => loadedPhotos?.map((p) => ({ url: p.url, width: p.width, height: p.height })),
    [loadedPhotos],
  )

  const hasBooklet = (album?.booklet.length ?? 0) > 0
  const boundIdx = useMemo(() => {
    if (!album || !song) return -1
    return album.booklet.findIndex((p) => p.songId && p.songId === song.id)
  }, [album, song])
  const bookletStart = boundIdx >= 0 ? boundIdx + 1 : hasBooklet ? 1 : 0
  // Only an uploaded booklet earns an entry point: an album with just its
  // cover has nothing worth opening from the lyrics view.
  const hasBookletRef = useRef(false)
  hasBookletRef.current = hasBooklet
  useEffect(() => {
    if (album && !hasBooklet) setBookletOpen(false)
  }, [album, hasBooklet])

  // The song's language picks the lyric fonts: the album's hand-set one is
  // read fresh from the album, the song's own comes with the song.
  const songLang = useMemo(() => {
    if (!song) return null
    const own = song.languageSource === 'song' ? song.language : undefined
    const albumLang = album?.id === song.albumId ? album.language : song.languageSource === 'album' ? song.language : undefined
    return songLanguage({
      language: own ?? albumLang,
      languageSource: own ? 'song' : 'album',
      lyrics: status === 'ready' ? lyrics?.lines.map((l) => l.text) : undefined,
      title: nativeTitle(song),
      album: song.album,
      artist: song.artist,
      albumTitles: album?.id === song.albumId ? album.discs.flatMap((d) => d.tracks.map(nativeTitle)) : undefined,
      genre: song.genre ?? (album?.id === song.albumId ? album.genre : undefined),
      isrc: song.isrc,
    })
  }, [song, album, lyrics, status])
  const translationLang = useMemo(
    () => (status === 'ready' && lyrics?.hasTranslation ? textLanguage(lyrics.lines.map((l) => l.translation ?? '').join('\n')) : null),
    [lyrics, status],
  )
  useEffect(() => useStore.getState().set({ songLang, translationLang }), [songLang, translationLang])
  useCustomFonts((s) => s.server && s.local) // re-render once custom fonts' languages are known

  const accent = settings.accent ?? palette.vibrant
  const font = resolveFont(settings.font, settings.style, songLang?.lang)
  const translationFont = resolveTranslationFont(settings.translationFont, settings.font, settings.style, translationLang ?? songLang?.lang)
  const cover = sized(song?.coverUrl, 800)

  const altTitle = useSecondTitleOf(song)
  const track: Track | undefined = useMemo(
    () =>
      song && {
        id: song.id,
        url: streamUrl(song.id),
        fileName: song.id,
        title: song.title,
        altTitle,
        artist: song.artist,
        album: song.album,
        cover,
        palette,
        lyrics,
        photos,
      },
    [song, altTitle, cover, palette, lyrics, photos],
  )

  // warm up every style chunk in the background so switching is instant
  useEffect(() => { if (!mobile) return prefetchStyles() }, [mobile])
  // panels are per visit
  useEffect(() => () => useStore.getState().set({ panel: null }), [])

  // idle → hide chrome (only while playing and no panel open); on a phone only
  // on the KTV stage, where a tap brings it back
  const hides = !mobile || (settings.style === 'ktv' && !coverView && !bookletOpen)
  useEffect(() => {
    if (!hides) return
    // the touch that brings the controls back presses none of them, nor a lyric
    const down = (e: PointerEvent) => {
      chrome.waking = e.pointerType === 'touch' && !!document.querySelector('.np .app.idle')
      wake()
    }
    const click = (e: MouseEvent) => {
      if (chrome.waking && (e.target as Element).closest('.chrome, .ktv-top, .pr-hud-right, .nl-visuals')) {
        e.preventDefault()
        e.stopPropagation()
      }
      // the lyric under it is asked after this
      setTimeout(() => (chrome.waking = false))
    }
    const wake = () => {
      setIdle(false)
      clearTimeout(idleTimer.current)
      // the controls stay longer while the mouse rests on them
      const delay = document.querySelector('.np :is(.dock, .ktv-controls):hover') ? 8000 : 2800
      idleTimer.current = window.setTimeout(() => {
        // something open or held down on them keeps them there
        if (document.querySelector('.np :is(.ui-select.open, .dock-pop, .ktv-acc-pop, .dock:active), dialog[open]')) wake()
        else setIdle(true)
      }, delay)
    }
    wake()
    window.addEventListener('pointermove', wake)
    window.addEventListener('pointerdown', down)
    window.addEventListener('click', click, true)
    window.addEventListener('keydown', wake)
    return () => {
      clearTimeout(idleTimer.current)
      chrome.waking = false
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('click', click, true)
      window.removeEventListener('keydown', wake)
    }
  }, [hides])

  // lumina's shortcuts; Space and Shift+←/→ are handled globally by the app
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      if (t.closest('input, textarea, [contenteditable], dialog[open], [role="slider"]')) return
      if (t.closest('select, .ui-select') && e.key !== 'Escape') return
      const st = useStore.getState()
      const P = usePlayer.getState()
      const lines = P.lyrics?.lines ?? []
      const k = e.key
      if (!e.repeat && !bookletOpenRef.current && (!st.panel || st.panel === 'styles')) {
        const style = STYLES.find((s) => st.settings.styleKeys[s.id] === k.toUpperCase())
        if (style) return st.selectStyle(style.id)
      }
      if (k === ' ' || ((k === 'ArrowLeft' || k === 'ArrowRight') && e.shiftKey)) return
      if (k === 'ArrowLeft') {
        if (!bookletOpenRef.current) engine.seek(engine.mediaTime - 5)
      } else if (k === 'ArrowRight') {
        if (!bookletOpenRef.current) engine.seek(engine.mediaTime + 5)
      } else if (k === 'ArrowUp' || k === 'ArrowDown') {
        e.preventDefault()
        if (!lines.length) return
        const i = findLineIndex(lines, engine.time + 0.05)
        const ni = Math.max(
          0,
          Math.min(lines.length - 1, i + (k === 'ArrowUp' ? (engine.time - (lines[i]?.start ?? 0) > 1.5 ? 0 : -1) : 1)),
        )
        engine.seekLyric(lines[ni].start - 0.05)
      } else if (k === '[' || k === '{') st.setOffset(currentOffsetMs() - (e.shiftKey ? 10 : 100))
      else if (k === ']' || k === '}') st.setOffset(currentOffsetMs() + (e.shiftKey ? 10 : 100))
      else if (k === 't' || k === 'T') st.setSetting('showTranslation', !st.settings.showTranslation)
      else if ((k === 'b' || k === 'B') && (hasBookletRef.current || bookletOpenRef.current)) setBookletOpen((o) => !o)
      else if (k === 'f' || k === 'F') toggleFullscreen()
      else if (k === 's' || k === 'S') st.set({ panel: st.panel === 'settings' ? null : 'settings' })
      else if ((k === 'l' || k === 'L') && useUI.getState().me?.canEdit && !P.current()?.kind && !P.lyricsPayload?.kind && !P.lyricsPayload?.borrowedFrom)
        st.set({ panel: st.panel === 'lyrics' ? null : 'lyrics' })
      else if (k === 'p' || k === 'P') st.set({ panel: st.panel === 'queue' ? null : 'queue' })
      else if (k === 'h' || k === '?') st.set({ panel: st.panel === 'help' ? null : 'help' })
      else if (k === 'm' || k === 'M') P.toggleMute()
      else if (k === 'y' || k === 'Y') {
        const tap = tapSync(lines, engine.time)
        const songId = st.currentKey
        if (tap && songId) {
          const ui = useUI.getState()
          const last = tapRef.current
          // while the last tap can still be undone, undo goes back to before it
          const again = last.songId === songId && ui.toasts.some((x) => x.id === last.toast)
          const before = again ? last.before : currentOffsetMs()
          const after = currentOffsetMs() + tap.deltaMs
          ui.dismiss(last.toast)
          st.setOffset(after)
          const id = toast(
            translate('player.nowPlaying.tapSyncToast', { line: tap.index + 1, offset: (after > 0 ? '+' : '') + (after / 1000).toFixed(2) }),
            'info',
            { label: translate('common.actions.undo'), run: () => useStore.getState().setOffset(before, songId) },
          )
          tapRef.current = { toast: id, songId, before }
        }
      } else if (k === 'Escape') {
        if (st.panel) st.set({ panel: null })
        else if (bookletOpenRef.current) setBookletOpen(false)
        else P.setNowPlaying(false)
      } else return
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const def = styleById(settings.style)
  const artwork = mobile && !!song && coverView && !bookletOpen && !previewing && (!panel || panel === 'queue')
  const hideChrome = idle && playing && !panel && hides
  const drawerOpen = panel === 'settings' || panel === 'help' || panel === 'styles'
  // the scenes follow (see chrome.ts), and a tooltip goes with the pointer
  useEffect(() => {
    chrome.hidden = hideChrome
    if (hideChrome) hideTooltip()
    return () => {
      chrome.hidden = false
    }
  }, [hideChrome])
  const closePanel = () => set({ panel: null })

  return (
    <motion.div
      className="np lumina"
      initial={{ y: '100%', borderRadius: 28 }}
      animate={{ y: 0, borderRadius: 0 }}
      exit={{ y: '100%', borderRadius: 28 }}
      transition={{ type: 'spring', stiffness: 220, damping: 30, mass: 0.9 }}
    >
      <div
        className={'app' + (hideChrome ? ' idle' : '') + (def.light ? ' light-ui' : '') + (settings.lyricSeek ? '' : ' no-lyric-seek')}
        style={
          {
            '--font': font,
            '--font-tr': translationFont,
            '--scale': settings.fontScale,
            '--wadj': settings.weight * 100,
            '--accent': accent,
            '--int': settings.intensity,
            '--pal-vibrant': palette.vibrant,
            '--pal-dark': palette.dark,
            '--pal-dominant': palette.dominant,
            '--pal-light': palette.light,
          } as CSSProperties
        }
      >
        {artwork ? <MobileArtwork onLyrics={() => changeView(false)} /> : track ? (
          // remount when saved lyrics change so styles re-measure
          <Stage
            key={(payload?.updatedAt ?? '') + (previewing ? 'p' : '')}
            track={track}
            lyrics={status === 'ready' ? lyrics : undefined}
            palette={palette}
            accent={accent}
            album={album?.id === song?.albumId ? album : undefined}
          />
        ) : (
          <div className="np-empty">
            <Music2 size={40} strokeWidth={1.4} />
            <div>{t('player.nowPlaying.empty')}</div>
          </div>
        )}

        <AnimatePresence>
          {bookletOpen && album && (
            <BookletReader
              album={album}
              start={bookletStart}
              songId={song?.id}
              embedded
              lookFrom="nowplaying"
              onClose={() => setBookletOpen(false)}
            />
          )}
          {bookletOpen && !album && (
            <motion.div className="bk embedded" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <span className="spinner" />
            </motion.div>
          )}
        </AnimatePresence>

        <div className="chrome">
          {!artwork && <div className="np-badges">
            {previewing && <span className="np-badge warn">{t('player.nowPlaying.previewing')}</span>}
            {!bookletOpen && !previewing && translating && <span className="np-badge" role="status">{t('lyrics.ai.busy')}</span>}
            {!bookletOpen && shownTranslation?.ai && settings.showTranslation && lyrics?.hasTranslation && (
              <span className="np-badge">{t('lyrics.ai.title')}</span>
            )}
            {!bookletOpen && status === 'loading' && <span className="np-badge">{t('player.nowPlaying.loadingLyrics')}</span>}
            {!bookletOpen && status === 'error' && <span className="np-badge warn">{t('player.nowPlaying.lyricsError')}</span>}
            {!bookletOpen && borrowed && status === 'ready' && (
              <button
                className={'np-badge' + (canEdit ? ' action' : '')}
                disabled={!canEdit}
                title={canEdit ? t('player.nowPlaying.borrowedLyricsOffTitle') : undefined}
                onClick={() => void setShowVocalLyrics(false)}
              >
                {t('player.nowPlaying.borrowedLyrics', { title: vocalLink?.vocal?.title ?? '…' })}
              </button>
            )}
            {!bookletOpen && !borrowed && status === 'none' && canEdit && vocalLink && !vocalLink.showLyrics && (
              <button className="np-badge action" onClick={() => void setShowVocalLyrics(true)}>
                {t('player.nowPlaying.showVocalLyrics')}
              </button>
            )}
            {!bookletOpen && kind && song && (!vocalLink || !canEdit || vocalLink.showLyrics) && (
              <button
                className={'np-badge' + (canEdit ? ' action' : '')}
                disabled={!canEdit}
                title={canEdit ? t('player.songKind.unmarkTitle') : undefined}
                onClick={async () => {
                  if (await confirmDialog(t('player.songKind.unmarkConfirm', { kind: songKindLabel(kind) }))) void markSongKind(song, '')
                }}
              >
                {kind === 'accompaniment' ? t('player.songKind.npAccompaniment') : t('player.songKind.npInstrumental')}
              </button>
            )}
            {!bookletOpen && !kind && status === 'none' && payload?.instrumental && <span className="np-badge">{t('player.nowPlaying.instrumental')}</span>}
            {!bookletOpen && !kind && !vocalLink && status === 'none' && !payload?.instrumental && canEdit && song && (
              <button className="np-badge action" onClick={() => set({ panel: 'lyrics' })}>
                {t(lookingUp ? 'player.nowPlaying.lookingUpLyrics' : 'player.nowPlaying.noLyricsSearch')}
              </button>
            )}
          </div>}
          {mobile ? (
            <MobileControls artwork={artwork} onView={changeView} canEdit={lyricsEditable}
              bookletOpen={bookletOpen} onBooklet={hasBooklet ? () => setBookletOpen((o) => !o) : undefined} />
          ) : <>
          <button className="ib help-btn" onClick={() => set({ panel: panel === 'help' ? null : 'help' })} title={t('player.nowPlaying.shortcutsTitle')}>
            <IHelp />
          </button>
          <Controls
            canEdit={lyricsEditable}
            onCollapse={() => usePlayer.getState().setNowPlaying(false)}
            bookletOpen={bookletOpen}
            onToggleBooklet={hasBooklet ? () => setBookletOpen((o) => !o) : undefined}
            hasBooklet={hasBooklet}
            hasBoundPage={boundIdx >= 0}
          />
          </>}
        </div>

        <div className={'panel-host' + (drawerOpen ? ' open' : '')}>
          {panel === 'settings' && <SettingsPanel />}
          {panel === 'help' && <HelpPanel />}
          {panel === 'styles' && <StylePanel />}
        </div>
        {drawerOpen && <div className="panel-scrim" onClick={closePanel} />}
      </div>

      <AnimatePresence>{panel === 'queue' && (mobile ? (
        <MobileSheet title={t('player.bar.queue')} panel onClose={closePanel}>
          <QueuePanel onClose={closePanel} />
        </MobileSheet>
      ) : <QueuePanel onClose={closePanel} />)}</AnimatePresence>
      <AnimatePresence>
        {panel === 'lyrics' && song && (lyricsEditable || (canEdit && lyricsDraft)) && (
          <LyricsPanel song={song} onClose={closePanel} onDraft={setLyricsDraft} />
        )}
      </AnimatePresence>
    </motion.div>
  )
}
