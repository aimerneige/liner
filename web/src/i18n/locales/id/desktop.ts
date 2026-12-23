/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: 'Pilih folder musik Anda',
    hint: 'Liner membaca musik di dalamnya dan menatanya di rak per album. File tetap di tempatnya; tidak ada yang dipindahkan atau diunggah.',
    choose: 'Pilih folder',
    change: 'Ganti folder',
    changeHint: 'Sampul, lirik, dan semua yang sudah ditata tetap tersimpan dan terhubung ke album yang sama di folder baru.',
  },
  start: {
    failed: 'Liner tidak dapat dibuka',
    failedHint: 'Coba lagi. Jika tetap gagal, penyebabnya ada di log.',
    retry: 'Coba lagi',
    openLogs: 'Buka folder log',
    quit: 'Keluar',
    unsaved: 'Ada perubahan yang belum disimpan dan akan hilang jika ditutup.',
    discard: 'Buang perubahan',
    stay: 'Lanjut mengedit',
  },
  about: {
    title: 'Tentang',
    versionHint: 'Saat melaporkan masalah, sertakan nomor versi ini dan log.',
    data: 'Data',
    dataHint: 'Sampul, lirik, hasil pindaian, dan lainnya disimpan di folder ini dan tetap ada setelah Liner dihapus. Untuk mencadangkan, tutup Liner lalu salin seluruh folder.',
    openData: 'Buka folder data',
    log: 'Log',
    logHint: 'Mencatat kerja Liner dan penyebab kesalahan.',
    openFailed: 'Folder tidak dapat dibuka. Buka sendiri: {folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner tidak dapat membaca pustaka musik; mulai ulang Liner',
        navidromeUnreachable: 'Liner tidak dapat membaca pustaka musik; mulai ulang Liner',
        navidromeMadeUpPaths: 'File musik album ini tidak ditemukan; mulai ulang Liner lalu coba lagi',
      },
    },
    library: {
      empty: 'Belum ada musik di folder ini. Musik yang ditambahkan akan muncul di sini dengan sendirinya.',
      issues: { explain: 'Tag-nya tidak memuat album atau artis, jadi sementara ada di "[Unknown Album]" / "[Unknown Artist]". Lengkapi tag agar muncul di pustaka.' },
      writeback: { done: '{count} perubahan ditulis; folder musik sedang dibaca ulang' },
    },
    lyrics: { panel: { sourceEmbedded: 'Lirik di dalam file musik (belum disimpan ke Liner)' } },
    packaging: {
      release: {
        keep: 'Simpan semua gambar asli di komputer ini',
        keepAgain: 'Lengkapi gambar asli di komputer ini',
        keepHint: 'Gambar asli disimpan selamanya di komputer ini; membukanya tidak lagi mengakses Cover Art Archive. Secara bawaan tidak ada yang disimpan.',
        kept: 'Tersimpan di komputer ini',
      },
      editor: {
        titles: { hint: 'Satu lagu dapat memiliki judul dalam beberapa bahasa. Yang berbintang ditampilkan lebih dulu dan semuanya dapat dicari. Hanya disimpan di Liner; file musik tidak berubah.' },
        meta: { hint: 'Kosongkan untuk memakai tag dari file musik. Perubahan hanya disimpan di Liner dan tidak pernah mengubah file.' },
      },
    },
    settings: {
      llm: { privacy: 'Kunci hanya ada di komputer ini dan tidak ditampilkan lagi. Saat menerjemahkan, Liner mengirim lirik baris demi baris ke layanan ini.' },
      server: {
        title: 'Sumber daring',
        scanArchive: 'Arsipkan pindaian di komputer ini',
        scanArchiveHint: 'Jika aktif, Anda dapat menyimpan gambar asli Cover Art Archive selamanya di komputer ini. Secara bawaan gambar hanya diunduh saat dibuka dan tidak disimpan. Menonaktifkan hanya menyembunyikan tombol; gambar yang diarsipkan tetap ada.',
      },
      library: {
        intro: 'Sampul, kemasan, lirik, dan lainnya disimpan di Liner dan terhubung ke album dan lagu. Setelah folder musik diganti atau tag diubah, Liner menautkan sendiri yang sudah pasti; sisanya dikonfirmasi di sini.',
        allGood: 'Semua data cocok dengan album dan lagu di folder musik.',
        missingHint: 'Data kembali sendiri saat musiknya ada lagi di folder. Anda juga dapat mencari dan menautkannya secara manual. Jika dibiarkan, tidak ada yang dihapus.',
        albumGone: 'Album ini tidak ada lagi di folder musik. Mungkin ini:',
        albumGoneNoHint: 'Album ini tidak ada lagi di folder musik.',
        errors: { noTarget: 'Pilihan Anda tidak ada lagi di folder musik' },
      },
    },
    tags: {
      save: { doneScan: '{count} file ditulis; folder musik sedang dibaca ulang' },
      status: { readOnly: 'Liner tidak dapat menulis ke folder musik {folder}; periksa izin folder tersebut. Pemutaran musik tidak terpengaruh.' },
      paths: { elsewhere: 'Beberapa lagu tidak ditemukan di folder musik {folder}. Biasanya cukup mulai ulang Liner.' },
      section: {
        intro: 'Edit tag di dalam file musik. Liner menata album berdasarkan tag ini; jika salah (teks rusak, album terpecah, artis album tidak ada), perbaikannya dilakukan di file.',
        rescan: 'Setelah menulis, Liner membaca ulang sendiri file yang berubah.',
      },
    },
  },
} as const
