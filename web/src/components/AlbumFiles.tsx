import { AnimatePresence } from 'motion/react'
import { Download, FileAudio, FolderOpen, FolderSync } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, tagsApi, type AlbumDetail } from '../api/client'
import { useT } from '../i18n'
import { desktopBridge, isDesktop } from '../lib/desktop'
import { WritebackDialog } from '../pages/WritebackDialog'
import { toast } from '../store/ui'
import { AlbumEditions } from './AlbumEditions'

/** An album's music files: download a copy, open them in the tag editor, or write Liner's data into them. */
export function AlbumFiles({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const t = useT()
  const navigate = useNavigate()
  const [writeback, setWriteback] = useState(false)

  // the tag editor, in the folder that holds the album's files
  const openFiles = async () => {
    try {
      const { folder } = await tagsApi.albumFolder(album.id)
      navigate('/tags' + (folder ? '?p=' + encodeURIComponent(folder) : ''), { state: { back: `/album/${encodeURIComponent(album.id)}/edit` } })
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const showFiles = async () => {
    try {
      const { folder } = await tagsApi.albumFolder(album.id)
      if (!(await desktopBridge()?.showAlbumFolder(folder))) toast(t('desktop.about.openFailed', { folder }), 'error')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  return (
    <>
      <div className="ed-files">
        <div>
          <a className="btn sm" href={api.albumExportUrl(album.id)} download>
            <Download size={15} /> {t('library.album.export')}
          </a>
          <span className="faint">{t('library.album.exportHint')}</span>
        </div>
        {isDesktop && (
          <div>
            <button className="btn sm" onClick={() => void showFiles()}>
              <FolderOpen size={15} /> {t('desktop.folder.show')}
            </button>
            <span className="faint">{t('desktop.folder.showHint')}</span>
          </div>
        )}
        {album.canEditFiles && (
          <>
            <div>
              <button className="btn sm" onClick={() => void openFiles()}>
                <FileAudio size={15} /> {t('tags.section.open')}
              </button>
              <span className="faint">{t('library.album.musicFilesHint')}</span>
            </div>
            <div>
              <button className="btn sm" onClick={() => setWriteback(true)}>
                <FolderSync size={15} /> {t('library.album.writeback')}
              </button>
              <span className="faint">{t('library.album.writebackHint')}</span>
            </div>
          </>
        )}
        <AnimatePresence>
          {writeback && (
            <WritebackDialog
              albumId={album.id}
              title={album.name}
              onClose={() => setWriteback(false)}
              onDone={() => void onChanged().catch((e) => toast((e as Error).message, 'error'))}
            />
          )}
        </AnimatePresence>
      </div>
      <AlbumEditions key={album.id} album={album} onChanged={onChanged} />
    </>
  )
}
