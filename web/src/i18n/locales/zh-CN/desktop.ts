/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: '选择你的音乐文件夹',
    hint: 'Liner 会读取里面的音乐，按专辑摆上唱片柜。文件留在原处，不会被移动，也不会上传。',
    choose: '选择文件夹',
    change: '更换文件夹',
    changeHint: '封面、歌词等已整理的内容会保留，并对应到新文件夹里相同的专辑。',
  },
  start: {
    failed: 'Liner 无法启动',
    failedHint: '可以重试一次。如果还是不行，日志里记录了原因。',
    retry: '重试',
    openLogs: '打开日志文件夹',
    quit: '退出',
    unsaved: '有修改还没有保存，关闭后会丢失。',
    discard: '放弃修改',
    stay: '继续编辑',
  },
  about: {
    title: '关于',
    versionHint: '反馈问题时，请附上这个版本号和日志。',
    data: '数据',
    dataHint: '封面、歌词、扫描图等都保存在这个文件夹里，卸载后仍会保留。备份时先退出 Liner，再复制整个文件夹。',
    openData: '打开数据文件夹',
    log: '日志',
    logHint: '记录了 Liner 的运行情况和出错原因。',
    openFailed: '打不开文件夹，请手动前往：{folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner 读不到音乐库，请重新启动 Liner',
        navidromeUnreachable: 'Liner 读不到音乐库，请重新启动 Liner',
        navidromeMadeUpPaths: '找不到这张专辑的音乐文件，请重新启动 Liner 再试',
      },
    },
    library: {
      empty: '这个文件夹里还没有找到音乐。把音乐放进去后，会自动出现在这里。',
      issues: { explain: '它们的标签缺少专辑或艺术家，暂时归在「[Unknown Album]」/「[Unknown Artist]」下。补全标签后就会出现在资料库里。' },
      writeback: { done: '已写回 {count} 项修改，正在重新读取音乐文件夹' },
    },
    lyrics: { panel: { sourceEmbedded: '音乐文件自带的歌词（尚未保存到 Liner）' } },
    packaging: {
      release: {
        keep: '保存全部原图到这台电脑',
        keepAgain: '补全这台电脑上的原图',
        keepHint: '原图会永久保存在这台电脑上，之后打开不再访问 Cover Art Archive。默认不保存。',
        kept: '已保存在这台电脑',
      },
      editor: {
        titles: { hint: '每首歌可以有多种语言的歌名，优先显示带星标的一种，每一种都能搜索到。只保存在 Liner，不会修改音乐文件。' },
        meta: { hint: '留空表示使用音乐文件里的标签。这些修改只保存在 Liner，不会改动音乐文件。' },
      },
    },
    settings: {
      llm: { privacy: '密钥只保存在这台电脑，保存后不再显示。翻译时，Liner 把歌词逐行发给这个接口。' },
      server: {
        title: '在线资料',
        scanArchive: '在这台电脑上存档扫描图',
        scanArchiveHint: '开启后，可以主动把 Cover Art Archive 的原图永久保存到这台电脑。默认仍只在打开时下载、不保存。关闭只隐藏入口，已存档的图片会保留。',
      },
      library: {
        intro: '封面、包装、歌词等数据保存在 Liner 中，对应到专辑和歌曲。更换音乐文件夹或修改标签后，Liner 会自动关联能确定的部分，其余在这里确认。',
        allGood: '所有数据都已对应到音乐文件夹中的专辑和歌曲。',
        missingHint: '音乐回到音乐文件夹后会自动恢复。也可以搜索并手动关联；不处理也不会删除数据。',
        albumGone: '音乐文件夹中已没有这张专辑，它可能是：',
        albumGoneNoHint: '音乐文件夹中已没有这张专辑。',
        errors: { noTarget: '音乐文件夹中已没有所选的项目' },
      },
    },
    tags: {
      save: { doneScan: '已写入 {count} 个文件，正在重新读取音乐文件夹' },
      status: { readOnly: 'Liner 不能写入音乐文件夹 {folder}，请检查这个文件夹的权限。只听歌不受影响。' },
      paths: { elsewhere: '有些歌曲在音乐文件夹 {folder} 里找不到对应的文件，重新启动 Liner 通常可以解决。' },
      section: {
        intro: '编辑音乐文件里的标签。Liner 按这些标签整理专辑，标签有误（乱码、专辑被拆开、缺少专辑艺术家）时要在文件里修改。',
        rescan: '写入后 Liner 会自动重新读取改过的文件。',
      },
    },
  },
} as const
