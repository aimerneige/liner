import type { TranslationSchema } from '../../types'

export const common = {
  nav: {
    albums: 'Albums',
    cabinet: 'Cabinet',
    artists: 'Artists',
    search: 'Search',
    nowPlaying: 'Now Playing',
    logout: 'Sign out',
    notFound: 'Page not found',
    language: 'Language',
    settings: 'Settings',
  },
  login: {
    subtitle: 'Sign in with your Navidrome account',
    username: 'Username',
    password: 'Password',
    submit: 'Sign in',
  },
  actions: {
    play: 'Play',
    pause: 'Pause',
    shuffle: 'Shuffle',
    playAll: 'Play All',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    delete: 'Delete',
    clear: 'Clear',
    reset: 'Reset',
    back: 'Back',
    edit: 'Edit',
    search: 'Search',
    import: 'Import',
    remove: 'Remove',
    saved: 'Saved',
    deleted: 'Deleted',
  },
  format: {
    minutes: '{m} min',
    hoursMinutes: '{h} hr {m} min',
  },
} satisfies TranslationSchema['common']
