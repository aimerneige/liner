import type { TranslationSchema } from '../../types'

export const player = {
  bar: {
    expandNowPlaying: 'Expand Now Playing',
    selectAlbum: 'Select an album to start playing',
    shuffle: 'Shuffle',
    prev: 'Previous',
    next: 'Next',
    repeat: 'Repeat mode',
    queue: 'Play queue',
    progress: 'Playback progress',
    mute: 'Mute',
    volume: 'Volume',
  },
  queue: {
    title: 'Play Queue',
    count: '{count} tracks',
    clear: 'Clear',
    empty: 'Queue is empty',
    playedNext: 'Queued {count} to play next',
    enqueued: 'Added {count} to queue',
    playError: 'Could not play "{title}"',
  },
  trackList: {
    accompanimentBadge: 'Inst.',
    accompanimentTitle: 'Marked as accompaniment track',
    hasAccompanimentTitle: 'Linked to accompaniment track',
    hasLyricsTitle: 'Has lyrics',
  },
  booklet: {
    prevPage: 'Previous page',
    nextPage: 'Next page',
    jumpToCurrentSong: 'Jump to current song',
    openBooklet: 'Open booklet',
  },
  nowPlaying: {
    empty: 'Nothing playing',
    previewing: 'Preview · Unsaved',
    loadingLyrics: 'Loading lyrics…',
    lyricsError: 'Failed to load lyrics',
    instrumental: 'Instrumental',
    noLyricsSearch: 'No lyrics · Search',
    shortcutsTitle: 'Shortcuts (H)',
    tapSyncToast: 'Tap-synced to line {line} · offset {offset}s',
  },
} satisfies TranslationSchema['player']
