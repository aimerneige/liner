import { AnimatePresence } from 'motion/react'
import {
  BookOpen,
  ChevronDown,
  Disc3,
  Ellipsis,
  Languages,
  ListMusic,
  Maximize,
  MonitorSpeaker,
  MicVocal,
  MoonStar,
  Palette,
  Pause,
  Pencil,
  Play,
  Repeat,
  Repeat1,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import { useTranslationChoice } from '../lyrics/useTranslationChoice'
import { useLocation, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { sized } from '../api/client'
import { useT } from '../i18n'
import { isDesktop } from '../lib/desktop'
import { useSleep } from '../lib/sleep'
import { useSwipe } from '../lib/mobile'
import { toggleFullscreen } from '../lumina/components/Controls'
import { useStore } from '../lumina/core/store'
import { usePlayer } from '../store/player'
import { Cover } from './Cover'
import { DevicesPanel } from './DevicesPanel'
import { MobileSheet } from './MobileSheet'
import { Select } from './Select'
import { Progress, Volume } from './PlayerBar'
import { SecondTitle } from './SecondTitle'
import { SleepPanel } from './SleepPanel'

export function MobileArtwork({ onLyrics }: { onLyrics: () => void }) {
  const t = useT()
  const song = usePlayer((s) => s.queue[s.index])
  const P = usePlayer.getState()
  const swipe = useSwipe({
    down: () => P.setNowPlaying(false),
    left: () => P.next(),
    right: () => P.back(),
  })
  return (
    song && (
      <div className="mobile-artwork">
        <button {...swipe} onClick={onLyrics} aria-label={t('lyrics.panel.title')}>
          <Cover key={song.id} src={sized(song.coverUrl, 900)} fallback={song.album} />
        </button>
        <div className="mobile-song">
          <strong>{song.title}</strong>
          <SecondTitle song={song} className="second" />
          <span>
            {song.artist} · {song.album}
          </span>
        </div>
      </div>
    )
  )
}

export function MobileControls({
  artwork,
  onView,
  canEdit,
  bookletOpen,
  onBooklet,
}: {
  artwork: boolean
  onView: (artwork: boolean) => void
  canEdit: boolean
  bookletOpen: boolean
  onBooklet?: () => void
}) {
  const t = useT()
  const P = usePlayer.getState()
  const song = usePlayer((s) => s.queue[s.index])
  const playing = usePlayer((s) => s.playing)
  const repeat = usePlayer((s) => s.repeat)
  const shuffle = usePlayer((s) => !!s.unshuffled)
  const { style, showTranslation } = useStore((s) => s.settings)
  const set = useStore((s) => s.set)
  const setSetting = useStore((s) => s.setSetting)
  const translations = useTranslationChoice()
  const navigate = useNavigate()
  const location = useLocation()
  const [tools, setTools] = useState(false)
  const [devices, setDevices] = useState(false)
  const [sleep, setSleepOpen] = useState(false)
  const sleeping = useSleep((s) => !!s.sleep)
  const deck = !artwork && !bookletOpen && song && (style === 'cd' || style === 'vinyl' || style === 'tape')
  const collapse = () => P.setNowPlaying(false)
  const swipe = useSwipe({ down: collapse })
  const view = () => {
    if (bookletOpen) onBooklet?.()
    else onView(!artwork)
  }
  const open = (panel: 'lyrics' | 'styles' | 'settings') => {
    setTools(false)
    if (bookletOpen) onBooklet?.()
    onView(false)
    set({ panel })
  }

  return (
    <>
      {artwork && (
        <button className="art-collapse" {...swipe} onClick={collapse} aria-label={t('lyrics.lumina.controls.collapse')}>
          <ChevronDown />
          <span>{t('common.nav.nowPlaying')}</span>
        </button>
      )}
      <div className={'mobile-dock dock' + (deck ? ' stereo' : '') + (artwork ? ' expanded' : '')}>
        {!deck && song && (
          <div className="dock-center">
            <Progress />
            <div className="mobile-transport">
              {artwork && (
                <button aria-pressed={shuffle} aria-label={t('player.bar.shuffle')} onClick={P.toggleShuffle}>
                  <Shuffle />
                </button>
              )}
              <button onClick={P.prev} aria-label={t('player.bar.prev')}>
                <SkipBack fill="currentColor" />
              </button>
              <button className="transport-play" onClick={P.toggle} aria-label={t(playing ? 'common.actions.pause' : 'common.actions.play')}>
                {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
              </button>
              <button onClick={() => P.next()} aria-label={t('player.bar.next')}>
                <SkipForward fill="currentColor" />
              </button>
              {artwork && (
                <button aria-pressed={repeat !== 'off'} aria-label={t('player.bar.repeat')} onClick={P.cycleRepeat}>
                  {repeat === 'one' ? <Repeat1 /> : <Repeat />}
                </button>
              )}
            </div>
          </div>
        )}
        <div className="mobile-tools">
          {!artwork && (
            <button {...swipe} aria-label={t('lyrics.lumina.controls.collapse')} onClick={collapse}>
              <ChevronDown />
            </button>
          )}
          <button onClick={view} aria-label={t(artwork || bookletOpen ? 'lyrics.panel.title' : 'common.actions.artwork')}>
            {artwork || bookletOpen ? <MicVocal /> : <Disc3 />}
            {artwork && t('lyrics.panel.title')}
          </button>
          <button className="style-btn" aria-label={t('lyrics.lumina.controls.styleTitle')} onClick={() => open('styles')}>
            <Palette />
          </button>
          <button aria-label={t('player.bar.queue')} onClick={() => set({ panel: 'queue' })}>
            <ListMusic />
          </button>
          <button aria-label={t('common.actions.more')} onClick={() => setTools(true)}>
            <Ellipsis />
          </button>
        </div>
      </div>
      <AnimatePresence>
      {tools && (
        <MobileSheet title={song?.title || t('common.nav.nowPlaying')} onClose={() => setTools(false)}>
          <Volume />
          {song?.albumId && (
            <button
              className="sheet-action"
              onClick={() => {
                if (!location.state?.nowPlaying) collapse()
                navigate(`/album/${encodeURIComponent(song.albumId)}`, { replace: !!location.state?.nowPlaying })
              }}
            >
              <Disc3 />
              {t('library.album.albumPage')}
            </button>
          )}
          {canEdit && song && (
            <button className="sheet-action" onClick={() => open('lyrics')}>
              <Pencil />
              {t('lyrics.lumina.controls.editLyricsTitle').replace(/\s*[(（]L[)）]$/, '')}
            </button>
          )}
          {onBooklet && (
            <button
              className="sheet-action"
              onClick={() => {
                setTools(false)
                onBooklet()
              }}
            >
              <BookOpen />
              {t(bookletOpen ? 'lyrics.panel.title' : 'library.album.booklet')}
            </button>
          )}
          <button className="sheet-action" aria-pressed={showTranslation} onClick={() => setSetting('showTranslation', !showTranslation)}>
            <Languages />
            {t('lyrics.lumina.settings.showTranslation')}
          </button>
          {translations.options.length > 1 && showTranslation && (
            <Select
              className="sheet-action"
              value={translations.value}
              options={translations.options}
              onChange={translations.choose}
              aria-label={t('lyrics.translations.switch', { lang: translations.name })}
              display={
                <>
                  <Languages />
                  {t('lyrics.translations.switch', { lang: translations.name })}
                </>
              }
            />
          )}
          <button
            className="sheet-action"
            aria-pressed={sleeping}
            onClick={() => {
              setTools(false)
              setSleepOpen(true)
            }}
          >
            <MoonStar />
            {t('player.sleep.title')}
          </button>
          {!isDesktop && (
            <button
              className="sheet-action"
              onClick={() => {
                setTools(false)
                setDevices(true)
              }}
            >
              <MonitorSpeaker />
              {t('player.devices.title')}
            </button>
          )}
          <button className="sheet-action" onClick={() => open('settings')}>
            <Settings />
            {t('common.nav.settings')}
          </button>
          {document.fullscreenEnabled && (
            <button
              className="sheet-action"
              onClick={() => {
                setTools(false)
                toggleFullscreen()
              }}
            >
              <Maximize />
              {t('lyrics.lumina.help.fullscreen')}
            </button>
          )}
        </MobileSheet>
      )}
      </AnimatePresence>
      <AnimatePresence>
        {sleep && (
          <MobileSheet panel title={t('player.sleep.title')} onClose={() => setSleepOpen(false)}>
            <SleepPanel onClose={() => setSleepOpen(false)} />
          </MobileSheet>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {devices && (
          <MobileSheet panel title={t('player.devices.title')} onClose={() => setDevices(false)}>
            <DevicesPanel onClose={() => setDevices(false)} />
          </MobileSheet>
        )}
      </AnimatePresence>
    </>
  )
}
