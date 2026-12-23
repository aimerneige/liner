/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: '음악 폴더를 선택하세요',
    hint: '폴더 안의 음악을 읽어 앨범별로 진열합니다. 파일은 원래 자리에 그대로 있으며, 옮기거나 업로드하지 않습니다.',
    choose: '폴더 선택',
    change: '폴더 변경',
    changeHint: '커버와 가사 등 정리한 내용은 그대로 남고, 새 폴더의 같은 앨범에 이어집니다.',
  },
  start: {
    failed: 'Liner를 시작할 수 없습니다',
    failedHint: '다시 시도해 보세요. 그래도 안 되면 로그에 원인이 기록되어 있습니다.',
    retry: '다시 시도',
    openLogs: '로그 폴더 열기',
    quit: '종료',
    unsaved: '저장하지 않은 변경 사항이 있습니다. 닫으면 사라집니다.',
    discard: '변경 사항 버리기',
    stay: '계속 편집',
  },
  about: {
    title: '정보',
    versionHint: '문제를 알릴 때 이 버전 번호와 로그를 함께 보내 주세요.',
    data: '데이터',
    dataHint: '커버, 가사, 스캔 이미지 등은 이 폴더에 저장되며 제거해도 남아 있습니다. 백업하려면 Liner를 종료한 뒤 폴더 전체를 복사하세요.',
    openData: '데이터 폴더 열기',
    log: '로그',
    logHint: 'Liner의 동작과 오류 원인이 기록되어 있습니다.',
    openFailed: '폴더를 열 수 없습니다. 직접 열어 주세요: {folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner가 음악 라이브러리를 읽을 수 없습니다. Liner를 다시 시작하세요',
        navidromeUnreachable: 'Liner가 음악 라이브러리를 읽을 수 없습니다. Liner를 다시 시작하세요',
        navidromeMadeUpPaths: '이 앨범의 음악 파일을 찾을 수 없습니다. Liner를 다시 시작한 뒤 시도하세요',
      },
    },
    library: {
      empty: '이 폴더에서 아직 음악을 찾지 못했습니다. 음악을 넣으면 자동으로 여기에 나타납니다.',
      issues: { explain: '태그에 앨범이나 아티스트가 없어 임시로 "[Unknown Album]" / "[Unknown Artist]"에 들어 있습니다. 태그를 채우면 라이브러리에 나타납니다.' },
      writeback: { done: '변경 {count}건을 기록했습니다. 음악 폴더를 다시 읽는 중입니다' },
    },
    lyrics: { panel: { sourceEmbedded: '음악 파일에 포함된 가사(아직 Liner에 저장되지 않음)' } },
    packaging: {
      release: {
        keep: '원본을 모두 이 컴퓨터에 저장',
        keepAgain: '이 컴퓨터의 원본 채우기',
        keepHint: '원본이 이 컴퓨터에 계속 보관되어, 다음부터는 Cover Art Archive에 접속하지 않습니다. 기본값은 저장하지 않음입니다.',
        kept: '이 컴퓨터에 저장됨',
      },
      editor: {
        titles: { hint: '곡마다 여러 언어의 제목을 둘 수 있습니다. 별표한 제목이 먼저 표시되고 모두 검색됩니다. Liner에만 저장되며 음악 파일은 바뀌지 않습니다.' },
        meta: { hint: '비워 두면 음악 파일의 태그를 사용합니다. 변경 내용은 Liner에만 저장되며 음악 파일은 바뀌지 않습니다.' },
      },
    },
    settings: {
      llm: { privacy: '키는 이 컴퓨터에만 저장되고 다시 표시되지 않습니다. 번역할 때 Liner가 가사를 한 줄씩 이 API로 보냅니다.' },
      server: {
        title: '온라인 정보',
        scanArchive: '이 컴퓨터에 스캔 이미지 보관',
        scanArchiveHint: '켜면 Cover Art Archive 원본을 이 컴퓨터에 계속 보관하도록 선택할 수 있습니다. 기본적으로는 열 때만 내려받고 저장하지 않습니다. 꺼도 버튼만 숨겨지고 보관한 이미지는 남습니다.',
      },
      library: {
        intro: '커버, 패키지, 가사 등은 Liner에 저장되며 앨범과 곡에 연결됩니다. 음악 폴더를 바꾸거나 태그를 수정하면 확실한 것은 Liner가 자동으로 연결하고 나머지는 여기서 확인합니다.',
        allGood: '모든 데이터가 음악 폴더의 앨범과 곡에 연결되어 있습니다.',
        missingHint: '음악이 폴더에 돌아오면 자동으로 복구됩니다. 검색해서 직접 연결할 수도 있습니다. 그대로 두어도 데이터는 삭제되지 않습니다.',
        albumGone: '이 앨범은 음악 폴더에 없습니다. 다음 앨범일 수 있습니다:',
        albumGoneNoHint: '이 앨범은 음악 폴더에 없습니다.',
        errors: { noTarget: '선택한 항목이 음악 폴더에 없습니다' },
      },
    },
    tags: {
      save: { doneScan: '파일 {count}개에 기록했습니다. 음악 폴더를 다시 읽는 중입니다' },
      status: { readOnly: '음악 폴더 {folder}에 쓸 수 없습니다. 폴더 권한을 확인하세요. 음악 감상에는 영향이 없습니다.' },
      paths: { elsewhere: '음악 폴더 {folder}에서 찾을 수 없는 곡이 있습니다. 대부분 Liner를 다시 시작하면 해결됩니다.' },
      section: {
        intro: '음악 파일의 태그를 편집합니다. Liner는 이 태그로 앨범을 정리하므로 잘못된 태그(깨진 글자, 나뉜 앨범, 빠진 앨범 아티스트)는 파일에서 고쳐야 합니다.',
        rescan: '기록한 뒤 바뀐 파일은 Liner가 자동으로 다시 읽습니다.',
      },
    },
  },
} as const
