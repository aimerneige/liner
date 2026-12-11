import type { TranslationSchema } from '../../types'

export const player = {
  bar: {
    expandNowPlaying: '再生画面を開く',
    selectAlbum: 'アルバムを選んで再生を開始',
    shuffle: 'シャッフル再生',
    prev: '前の曲',
    next: '次の曲',
    repeat: 'リピートモード',
    queue: '再生キュー',
    progress: '再生位置',
    mute: 'ミュート',
    volume: '音量',
  },
  queue: {
    title: '再生キュー',
    count: '{count} 曲',
    clear: 'クリア',
    empty: 'キューは空です',
    playedNext: '{count} 曲を次に再生するよう追加しました',
    enqueued: '{count} 曲をキューに追加しました',
    playError: '「{title}」を再生できませんでした',
  },
  trackList: {
    accompanimentBadge: '伴奏',
    accompanimentTitle: '伴奏トラックとして指定済み',
    hasAccompanimentTitle: '伴奏トラックが紐付けられています',
    hasLyricsTitle: '歌詞あり',
  },
  booklet: {
    prevPage: '前のページ',
    nextPage: '次のページ',
    jumpToCurrentSong: '再生中の曲のページへ',
    openBooklet: 'ブックレットを開く',
  },
  nowPlaying: {
    empty: '再生中の曲はありません',
    previewing: 'プレビュー中 · 未保存',
    loadingLyrics: '歌詞を読み込み中…',
    lyricsError: '歌詞の読み込みに失敗しました',
    instrumental: 'インストゥルメンタル',
    noLyricsSearch: '歌詞なし · 歌詞を検索',
    shortcutsTitle: 'ショートカット (H)',
    tapSyncToast: '{line} 行目にタップ同期 · オフセット {offset}s',
  },
} satisfies TranslationSchema['player']
