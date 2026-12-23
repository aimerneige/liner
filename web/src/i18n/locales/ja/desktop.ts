/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: '音楽フォルダーを選んでください',
    hint: '中の音楽を読み取り、アルバムごとに棚へ並べます。ファイルは元の場所のままで、移動もアップロードもしません。',
    choose: 'フォルダーを選ぶ',
    change: 'フォルダーを変更',
    changeHint: 'ジャケットや歌詞など整理した内容は残り、新しいフォルダーの同じアルバムに引き継がれます。',
  },
  start: {
    failed: 'Liner を起動できません',
    failedHint: 'もう一度お試しください。それでも起動しない場合は、ログに原因が記録されています。',
    retry: '再試行',
    openLogs: 'ログのフォルダーを開く',
    quit: '終了',
    unsaved: '保存していない変更があります。閉じると失われます。',
    discard: '変更を破棄',
    stay: '編集を続ける',
  },
  about: {
    title: 'Liner について',
    versionHint: '問題を報告するときは、このバージョン番号とログを添えてください。',
    data: 'データ',
    dataHint: 'ジャケット、歌詞、スキャン画像などはこのフォルダーに保存され、アンインストールしても残ります。バックアップするときは、Liner を終了してからフォルダーごとコピーしてください。',
    openData: 'データのフォルダーを開く',
    log: 'ログ',
    logHint: 'Liner の動作とエラーの原因が記録されています。',
    openFailed: 'フォルダーを開けません。直接開いてください：{folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner が音楽ライブラリを読み取れません。Liner を再起動してください',
        navidromeUnreachable: 'Liner が音楽ライブラリを読み取れません。Liner を再起動してください',
        navidromeMadeUpPaths: 'このアルバムの音楽ファイルが見つかりません。Liner を再起動してからお試しください',
      },
    },
    library: {
      empty: 'このフォルダーにはまだ音楽が見つかりません。音楽を入れると自動でここに表示されます。',
      issues: { explain: 'タグにアルバムかアーティストがないため、仮に「[Unknown Album]」/「[Unknown Artist]」に入れています。タグを補うとライブラリに表示されます。' },
      writeback: { done: '{count} 件の変更を書き戻しました。音楽フォルダーを読み直しています' },
    },
    lyrics: { panel: { sourceEmbedded: '音楽ファイルに含まれる歌詞（Liner には未保存）' } },
    packaging: {
      release: {
        keep: '原画像をすべてこのパソコンに保存',
        keepAgain: 'このパソコンの原画像を補完',
        keepHint: '原画像はこのパソコンにずっと保存され、次からは Cover Art Archive にアクセスしません。既定では保存しません。',
        kept: 'このパソコンに保存済み',
      },
      editor: {
        titles: { hint: '曲ごとに複数の言語の曲名を持てます。星を付けたものが優先して表示され、どれでも検索できます。保存先は Liner だけで、音楽ファイルは変更しません。' },
        meta: { hint: '空欄の場合は音楽ファイルのタグを使います。変更は Liner だけに保存され、音楽ファイルは変わりません。' },
      },
    },
    settings: {
      llm: { privacy: 'キーはこのパソコンにだけ保存され、保存後は表示されません。翻訳時に Liner が歌詞を 1 行ずつこの API に送ります。' },
      server: {
        title: 'オンライン情報',
        scanArchive: 'スキャン画像をこのパソコンに保管',
        scanArchiveHint: 'オンにすると、Cover Art Archive の原画像をこのパソコンにずっと保存できるようになります。既定では開いたときにダウンロードするだけで、保存しません。オフにしてもボタンが隠れるだけで、保管した画像は残ります。',
      },
      library: {
        intro: 'ジャケット、パッケージ、歌詞などは Liner に保存され、アルバムや曲に結び付いています。音楽フォルダーの変更やタグの編集のあと、確実なものは Liner が自動で関連付け、残りはここで確認します。',
        allGood: 'すべてのデータが音楽フォルダーのアルバムと曲に対応しています。',
        missingHint: '音楽がフォルダーに戻ると自動で元に戻ります。検索して手動で関連付けることもできます。そのままにしてもデータは削除されません。',
        albumGone: 'このアルバムは音楽フォルダーにありません。次のアルバムかもしれません：',
        albumGoneNoHint: 'このアルバムは音楽フォルダーにありません。',
        errors: { noTarget: '選んだ項目は音楽フォルダーにありません' },
      },
    },
    tags: {
      save: { doneScan: '{count} 個のファイルに書き込みました。音楽フォルダーを読み直しています' },
      status: { readOnly: '音楽フォルダー {folder} に書き込めません。フォルダーのアクセス権を確認してください。再生には影響ありません。' },
      paths: { elsewhere: '音楽フォルダー {folder} に見つからない曲があります。たいていは Liner を再起動すると直ります。' },
      section: {
        intro: '音楽ファイルのタグを編集します。Liner はこのタグをもとにアルバムをまとめるので、誤り（文字化け、分かれたアルバム、アルバムアーティストの欠落）はファイル側で直します。',
        rescan: '書き込んだあと、変更したファイルを Liner が自動で読み直します。',
      },
    },
  },
} as const
