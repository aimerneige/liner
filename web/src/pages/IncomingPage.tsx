import { Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, type Wish } from '../api/client'
import { confirmDialog } from '../components/ConfirmDialog'
import { facts, FindRelease } from '../components/FindRelease'
import { MobileBack } from '../components/MobileNavigation'
import { useT } from '../i18n'
import { useMobile } from '../lib/mobile'
import { toast } from '../store/ui'
import './wishes.css'

/** Albums that were looked up at MusicBrainz and wait for their music files. */
export default function IncomingPage() {
  const t = useT()
  const mobile = useMobile()
  const navigate = useNavigate()
  const [list, setList] = useState<Wish[]>()
  const [adding, setAdding] = useState(false)
  useEffect(() => void api.incoming().then(setList, (e) => toast((e as Error).message, 'error')), [])

  const remove = async (w: Wish) => {
    if (!(await confirmDialog(t('library.incoming.removeConfirm', { name: w.title }), { danger: true, confirmLabel: t('common.actions.remove') }))) return
    try {
      await api.deleteIncoming(w.id)
      setList((l) => l?.filter((x) => x.id !== w.id))
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  return (
    <div className="page incoming">
      <div className="page-head">
        {mobile && <MobileBack />}
        <h1 className="page-title">{t('library.incoming.title')}</h1>
        <span className="spacer" />
        <button className="btn primary" onClick={() => setAdding(true)}>
          <Plus size={16} /> {t('library.incoming.add')}
        </button>
      </div>
      {list?.length === 0 && <div className="empty">{t('library.incoming.empty')}</div>}
      <ul className="wish-list">
        {list?.map((w) => (
          <li key={w.id}>
            <div className="wish-text">
              <b>{w.title}</b>
              <span>{w.artist}</span>
              <span className="faint">{facts(w)}</span>
              {w.uploadedAt && <span className="faint">{t('library.incoming.uploaded')}</span>}
            </div>
            <div className="wish-tools">
              {!w.uploadedAt && (
                <Link className="btn sm" to={`/incoming/${w.id}`}>
                  <Upload size={15} /> {t('library.incoming.upload')}
                </Link>
              )}
              <button className="icon-btn sm" aria-label={t('common.actions.remove')} title={t('common.actions.remove')} onClick={() => void remove(w)}>
                <Trash2 size={15} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <FindRelease
        open={adding}
        title={t('library.incoming.add')}
        hint={t('library.incoming.pickHint')}
        search={api.incomingReleases}
        onClose={() => setAdding(false)}
        onPick={async (id) => navigate(`/incoming/${(await api.addIncoming(id)).id}`)}
      />
    </div>
  )
}
