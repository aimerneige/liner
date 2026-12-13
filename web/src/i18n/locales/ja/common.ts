import type { TranslationSchema } from '../../types'

export const common = {
  nav: {
    albums: 'アルバム',
    cabinet: 'CDラック',
    artists: 'アーティスト',
    search: '検索',
    nowPlaying: '再生中',
    logout: 'ログアウト',
    notFound: 'ページが見つかりません',
    language: '言語',
    settings: '設定',
  },
  login: {
    subtitle: 'Navidrome アカウントでログイン',
    username: 'ユーザー名',
    password: 'パスワード',
    submit: 'ログイン',
  },
  actions: {
    play: '再生',
    pause: '一時停止',
    shuffle: 'シャッフル',
    playAll: 'すべて再生',
    save: '保存',
    cancel: 'キャンセル',
    close: '閉じる',
    delete: '削除',
    clear: 'クリア',
    reset: 'リセット',
    back: '戻る',
    edit: '編集',
    search: '検索',
    import: 'インポート',
    remove: '削除',
    saved: '保存しました',
    deleted: '削除しました',
  },
  format: {
    minutes: '{m} 分',
    hoursMinutes: '{h} 時間 {m} 分',
  },
} satisfies TranslationSchema['common']
