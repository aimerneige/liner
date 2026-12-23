/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: 'Choose your music folder',
    hint: 'Liner reads the music in it and puts it on the shelf as albums. The files stay where they are; nothing is moved or uploaded.',
    choose: 'Choose folder',
    change: 'Change folder',
    changeHint: 'Covers, lyrics and everything else you have arranged stay, and go with the same albums in the new folder.',
  },
  start: {
    failed: 'Liner could not start',
    failedHint: 'Try again. If that does not help, the log says why.',
    retry: 'Try again',
    openLogs: 'Open log folder',
    quit: 'Quit',
    unsaved: 'Some changes are not saved and will be lost if you close.',
    discard: 'Discard changes',
    stay: 'Keep editing',
  },
  about: {
    title: 'About',
    versionHint: 'When you report a problem, please include this version and the log.',
    data: 'Data',
    dataHint: 'Covers, lyrics, scans and so on are kept in this folder, also after uninstalling. To back it up, quit Liner and copy the whole folder.',
    openData: 'Open data folder',
    log: 'Log',
    logHint: 'Says what Liner did and why something failed.',
    openFailed: 'The folder could not be opened. You can find it here: {folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner cannot read the music library; please restart Liner',
        navidromeUnreachable: 'Liner cannot read the music library; please restart Liner',
        navidromeMadeUpPaths: 'This album’s music files cannot be found; please restart Liner and try again',
      },
    },
    library: {
      empty: 'No music found in this folder yet. Add some and it will appear here by itself.',
      issues: { explain: 'Their tags lack an album or an artist, so they are under "[Unknown Album]" / "[Unknown Artist]" for now. Fill in the tags to bring them in.' },
      writeback: { done: 'Wrote {count} changes; reading the music folder again' },
    },
    lyrics: { panel: { sourceEmbedded: 'Lyrics inside the music file (not saved to Liner)' } },
    packaging: {
      release: {
        keep: 'Keep all originals on this computer',
        keepAgain: 'Complete the originals on this computer',
        keepHint: 'The originals are kept on this computer for good; opening them no longer asks the Cover Art Archive. Nothing is kept by default.',
        kept: 'Kept on this computer',
      },
      editor: {
        titles: { hint: 'A song can have titles in several languages. The starred one is shown first, and every one can be searched for. They are saved in Liner only; music files stay unchanged.' },
        meta: { hint: 'Leave blank to use the tags in the music files. Changes are stored in Liner only and never modify the files.' },
      },
    },
    settings: {
      llm: { privacy: 'The key stays on this computer and is never shown again. When translating, Liner sends the lyrics to this endpoint line by line.' },
      server: {
        title: 'Online sources',
        scanArchive: 'Archive scans on this computer',
        scanArchiveHint: 'When on, you can choose to keep Cover Art Archive originals on this computer for good. By default they are still downloaded when opened and not kept. Turning this off only hides the buttons; archived pictures stay.',
      },
      library: {
        intro: 'Artwork, packaging, lyrics and so on are stored in Liner and belong to albums and songs. After a change of music folder or edited tags, Liner links what is certain by itself; the rest is confirmed here.',
        allGood: 'All data belongs to an album or song in the music folder.',
        missingHint: 'This comes back by itself when the music returns to the folder. You can also search and link it by hand. Nothing is deleted if you leave it.',
        albumGone: 'This album is no longer in the music folder. It may be:',
        albumGoneNoHint: 'This album is no longer in the music folder.',
        errors: { noTarget: 'What you chose is no longer in the music folder' },
      },
    },
    tags: {
      save: { doneScan: 'Wrote {count} files; reading the music folder again' },
      status: { readOnly: 'Liner cannot write to the music folder {folder}; check the folder’s permissions. Playing music is not affected.' },
      paths: { elsewhere: 'Some songs cannot be found in the music folder {folder}. Restarting Liner usually fixes this.' },
      section: {
        intro: 'Edit the tags inside the music files. Liner arranges albums by these tags; when they are wrong (garbled text, an album split in several, a missing album artist) the fix belongs in the files.',
        rescan: 'After writing, Liner reads the changed files again by itself.',
      },
    },
  },
} as const
