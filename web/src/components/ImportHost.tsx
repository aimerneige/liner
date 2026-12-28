import { Import } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { tagsApi } from '../api/client'
import { useT } from '../i18n'
import { dropped, openImport, useImport, type Picked } from '../lib/importMusic'
import { toast } from '../store/ui'
import { ImportDialog } from './ImportDialog'

/** pictures alone are for the editors' own places to drop them */
const music = (d: DataTransfer) => d.types.includes('Files') && !(d.items.length && [...d.items].every((i) => i.type.startsWith('image/')))

/** Importing music: the dialog, and the whole window as a place to drop it. For administrators. */
export function ImportHost() {
  const t = useT()
  const { can, open } = useImport()
  const [over, setOver] = useState(false)
  const [files, setFiles] = useState<Promise<Picked[]>>()

  useEffect(() => {
    tagsApi.status().then(
      (s) => useImport.setState({ can: s.ready && s.writable }),
      () => {},
    )
    return () => useImport.setState({ can: false, open: false })
  }, [])

  useEffect(() => {
    if (!can) return
    const onOver = (e: DragEvent) => {
      // a place of its own under the pointer takes it
      const ours = !e.defaultPrevented && !!e.dataTransfer && music(e.dataTransfer)
      const busy = !!document.querySelector('.pick-wrap:not(.import-pick), .confirm-wrap')
      if (ours) {
        e.preventDefault()
        if (busy) e.dataTransfer.dropEffect = 'none'
      }
      setOver(ours && !busy)
    }
    const onLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(false)
    }
    const onDrop = (e: DragEvent) => {
      setOver(false)
      if (e.defaultPrevented || !e.dataTransfer || !music(e.dataTransfer)) return
      e.preventDefault()
      if (document.querySelector('.pick-wrap:not(.import-pick), .confirm-wrap')) return
      const reading = dropped(e.dataTransfer)
      reading.catch((e: Error) => toast(e.message, 'error'))
      const { take } = useImport.getState()
      if (take) return take(reading)
      setFiles(reading)
      openImport()
    }
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [can])

  const close = () => {
    useImport.setState({ open: false })
    setFiles(undefined)
  }
  return createPortal(
    <>
      <AnimatePresence>{open && <ImportDialog key="import" dropped={files} onClose={close} />}</AnimatePresence>
      <AnimatePresence>
        {over && (
          <motion.div className="import-drop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            <div>
              <Import size={34} strokeWidth={1.6} />
              {t('library.import.drop')}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>,
    document.body,
  )
}
