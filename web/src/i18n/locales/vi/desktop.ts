/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: 'Chọn thư mục nhạc của bạn',
    hint: 'Liner đọc nhạc trong đó và xếp lên kệ theo album. Các tệp vẫn ở nguyên chỗ; không có gì bị di chuyển hay tải lên.',
    choose: 'Chọn thư mục',
    change: 'Đổi thư mục',
    changeHint: 'Bìa, lời bài hát và mọi thứ đã sắp xếp vẫn được giữ và khớp lại với cùng album trong thư mục mới.',
  },
  start: {
    failed: 'Không thể khởi động Liner',
    failedHint: 'Hãy thử lại. Nếu vẫn không được, nhật ký có ghi lý do.',
    retry: 'Thử lại',
    openLogs: 'Mở thư mục nhật ký',
    quit: 'Thoát',
    unsaved: 'Có thay đổi chưa lưu và sẽ mất khi đóng.',
    discard: 'Hủy thay đổi',
    stay: 'Tiếp tục chỉnh sửa',
  },
  about: {
    title: 'Giới thiệu',
    versionHint: 'Khi báo lỗi, hãy gửi kèm số phiên bản này và nhật ký.',
    data: 'Dữ liệu',
    dataHint: 'Bìa, lời bài hát, ảnh quét và các dữ liệu khác nằm trong thư mục này và vẫn được giữ sau khi gỡ cài đặt. Để sao lưu, hãy thoát Liner rồi sao chép cả thư mục.',
    openData: 'Mở thư mục dữ liệu',
    log: 'Nhật ký',
    logHint: 'Ghi lại hoạt động của Liner và nguyên nhân gây lỗi.',
    openFailed: 'Không mở được thư mục. Hãy tự mở: {folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner không đọc được thư viện nhạc; hãy khởi động lại Liner',
        navidromeUnreachable: 'Liner không đọc được thư viện nhạc; hãy khởi động lại Liner',
        navidromeMadeUpPaths: 'Không tìm thấy tệp nhạc của album này; hãy khởi động lại Liner rồi thử lại',
      },
    },
    library: {
      empty: 'Chưa tìm thấy nhạc trong thư mục này. Nhạc bạn thêm vào sẽ tự xuất hiện ở đây.',
      issues: { explain: 'Thẻ của chúng thiếu album hoặc nghệ sĩ nên tạm thời nằm trong "[Unknown Album]" / "[Unknown Artist]". Điền đủ thẻ thì chúng sẽ có trong thư viện.' },
      writeback: { done: 'Đã ghi {count} thay đổi; đang đọc lại thư mục nhạc' },
    },
    lyrics: { panel: { sourceEmbedded: 'Lời có sẵn trong tệp nhạc (chưa lưu vào Liner)' } },
    packaging: {
      release: {
        keep: 'Giữ mọi ảnh gốc trên máy tính này',
        keepAgain: 'Bổ sung ảnh gốc trên máy tính này',
        keepHint: 'Ảnh gốc được giữ lâu dài trên máy tính này; khi mở không cần truy cập Cover Art Archive nữa. Mặc định không giữ gì.',
        kept: 'Đã giữ trên máy tính này',
      },
      editor: {
        titles: { hint: 'Một bài hát có thể có tên bằng nhiều ngôn ngữ. Tên gắn sao được hiện trước và tên nào cũng tìm được. Chỉ lưu trong Liner; tệp nhạc không thay đổi.' },
        meta: { hint: 'Để trống để dùng thẻ trong tệp nhạc. Thay đổi chỉ lưu trong Liner và không bao giờ sửa tệp.' },
      },
    },
    settings: {
      llm: { privacy: 'Khóa chỉ ở trên máy tính này và không hiện lại. Khi dịch, Liner gửi lời bài hát từng dòng tới dịch vụ này.' },
      server: {
        title: 'Nguồn trực tuyến',
        scanArchive: 'Lưu trữ ảnh quét trên máy tính này',
        scanArchiveHint: 'Khi bật, bạn có thể giữ lâu dài ảnh gốc của Cover Art Archive trên máy tính này. Mặc định ảnh chỉ được tải khi mở và không giữ lại. Tắt đi chỉ ẩn các nút; ảnh đã lưu vẫn còn.',
      },
      library: {
        intro: 'Bìa, bao bì, lời bài hát, v.v. được lưu trong Liner và gắn với album, bài hát. Sau khi đổi thư mục nhạc hoặc sửa thẻ, Liner tự liên kết phần chắc chắn; phần còn lại xác nhận tại đây.',
        allGood: 'Mọi dữ liệu đều khớp với album và bài hát trong thư mục nhạc.',
        missingHint: 'Dữ liệu tự trở lại khi nhạc có lại trong thư mục. Bạn cũng có thể tìm và liên kết thủ công. Nếu để nguyên, không có gì bị xóa.',
        albumGone: 'Album này không còn trong thư mục nhạc. Có thể là:',
        albumGoneNoHint: 'Album này không còn trong thư mục nhạc.',
        errors: { noTarget: 'Mục đã chọn không còn trong thư mục nhạc' },
      },
    },
    tags: {
      save: { doneScan: 'Đã ghi {count} tệp; đang đọc lại thư mục nhạc' },
      status: { readOnly: 'Liner không thể ghi vào thư mục nhạc {folder}; hãy kiểm tra quyền của thư mục. Việc nghe nhạc không bị ảnh hưởng.' },
      paths: { elsewhere: 'Một số bài hát không tìm thấy trong thư mục nhạc {folder}. Thường chỉ cần khởi động lại Liner.' },
      section: {
        intro: 'Sửa thẻ trong tệp nhạc. Liner sắp xếp album theo các thẻ này; nếu thẻ sai (lỗi phông chữ, album bị tách, thiếu nghệ sĩ album) thì cần sửa trong tệp.',
        rescan: 'Sau khi ghi, Liner tự đọc lại các tệp đã đổi.',
      },
    },
  },
} as const
