/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: '選擇你的音樂資料夾',
    hint: 'Liner 會讀取裡面的音樂，依專輯擺上唱片櫃。檔案留在原處，不會被移動，也不會上傳。',
    choose: '選擇資料夾',
    change: '更換資料夾',
    changeHint: '封面、歌詞等已整理的內容會保留，並對應到新資料夾裡相同的專輯。',
  },
  start: {
    failed: 'Liner 無法啟動',
    failedHint: '可以重試一次。如果還是不行，記錄檔裡有原因。',
    retry: '重試',
    openLogs: '開啟記錄檔資料夾',
    quit: '結束',
    unsaved: '有修改尚未儲存，關閉後會遺失。',
    discard: '捨棄修改',
    stay: '繼續編輯',
  },
  about: {
    title: '關於',
    versionHint: '回報問題時，請附上這個版本號和記錄檔。',
    data: '資料',
    dataHint: '封面、歌詞、掃描圖等都儲存在這個資料夾裡，解除安裝後仍會保留。備份時先結束 Liner，再複製整個資料夾。',
    openData: '開啟資料所在的資料夾',
    log: '記錄檔',
    logHint: '記錄了 Liner 的運作情況和出錯原因。',
    openFailed: '無法開啟資料夾，請自行前往：{folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner 讀不到音樂庫，請重新啟動 Liner',
        navidromeUnreachable: 'Liner 讀不到音樂庫，請重新啟動 Liner',
        navidromeMadeUpPaths: '找不到這張專輯的音樂檔案，請重新啟動 Liner 再試',
      },
    },
    library: {
      empty: '這個資料夾裡還沒有找到音樂。把音樂放進去後，會自動出現在這裡。',
      issues: { explain: '它們的標籤缺少專輯或藝人，暫時歸在「[Unknown Album]」/「[Unknown Artist]」下。補齊標籤後就會出現在資料庫裡。' },
      writeback: { done: '已寫回 {count} 項修改，正在重新讀取音樂資料夾' },
    },
    lyrics: { panel: { sourceEmbedded: '音樂檔案內建的歌詞（尚未儲存到 Liner）' } },
    packaging: {
      release: {
        keep: '將全部原圖儲存到這台電腦',
        keepAgain: '補齊這台電腦上的原圖',
        keepHint: '原圖會永久儲存在這台電腦上，之後開啟不再連線 Cover Art Archive。預設不儲存。',
        kept: '已儲存在這台電腦',
      },
      editor: {
        titles: { hint: '每首歌可以有多種語言的歌名，優先顯示帶星號的一種，每一種都能搜尋到。只儲存在 Liner，不會修改音樂檔案。' },
        meta: { hint: '留空表示使用音樂檔案裡的標籤。這些修改只儲存在 Liner，不會更動音樂檔案。' },
      },
    },
    settings: {
      llm: { privacy: '金鑰只儲存在這台電腦，儲存後不再顯示。翻譯時，Liner 把歌詞逐行傳給這個介面。' },
      server: {
        title: '線上資料',
        scanArchive: '在這台電腦上封存掃描圖',
        scanArchiveHint: '開啟後，可以主動把 Cover Art Archive 的原圖永久儲存到這台電腦。預設仍只在開啟時下載、不儲存。關閉只隱藏入口，已封存的圖片會保留。',
      },
      library: {
        intro: '封面、包裝、歌詞等資料儲存在 Liner 中，對應到專輯和歌曲。更換音樂資料夾或修改標籤後，Liner 會自動關聯能確定的部分，其餘在這裡確認。',
        allGood: '所有資料都已對應到音樂資料夾中的專輯和歌曲。',
        missingHint: '音樂回到音樂資料夾後會自動恢復。也可以搜尋並手動關聯；不處理也不會刪除資料。',
        albumGone: '音樂資料夾中已沒有這張專輯，它可能是：',
        albumGoneNoHint: '音樂資料夾中已沒有這張專輯。',
        errors: { noTarget: '音樂資料夾中已沒有所選的項目' },
      },
    },
    tags: {
      save: { doneScan: '已寫入 {count} 個檔案，正在重新讀取音樂資料夾' },
      status: { readOnly: 'Liner 不能寫入音樂資料夾 {folder}，請檢查這個資料夾的權限。只聽歌不受影響。' },
      paths: { elsewhere: '有些歌曲在音樂資料夾 {folder} 裡找不到對應的檔案，重新啟動 Liner 通常可以解決。' },
      section: {
        intro: '編輯音樂檔案裡的標籤。Liner 依這些標籤整理專輯，標籤有誤（亂碼、專輯被拆開、缺少專輯藝人）時要在檔案裡修改。',
        rescan: '寫入後 Liner 會自動重新讀取改過的檔案。',
      },
    },
  },
} as const
