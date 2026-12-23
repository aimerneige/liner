import { AnimatePresence, motion } from 'motion/react'
import { Archive, ArrowLeft, Box, ExternalLink, FlipHorizontal2, Images, Maximize2, Orbit, Package, PackageOpen, RefreshCcw, Rotate3d, RotateCcw, RotateCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, printedCover, sized, withExtraDiscs, type AlbumDetail } from '../api/client'
import { AlbumEditor, EDITOR_SECTIONS } from '../components/AlbumEditor'
import { CaseInspector } from '../components/CaseInspector'
import { DEFAULT_ORBIT, JewelCase, rollOrbit, type CaseView, type OrbitState } from '../components/JewelCase'
import { useCaseArt } from '../components/useCaseArt'
import { useT } from '../i18n'
import { albumCache } from '../lib/cache'
import { cacheEditedAlbum } from '../lib/discArt'
import { getCaseTypeLabel } from '../packaging/labels'
import { discTag, individualPackaging, shownDiscNo } from '../packaging/liner'
import type { CutRequestState } from './PrintsPage'
import './albumedit.css'

const VIEWS = [
  ['closed', 'packaging.views.front', Package],
  ['open', 'packaging.views.open', PackageOpen],
  ['back', 'packaging.views.back', FlipHorizontal2],
  ['free', 'packaging.views.free360', Rotate3d],
] as const

/**
 * Editing an album: its own page, with the 3D case beside the forms so every
 * upload, thickness and packaging change shows on it at once (with 360° spin).
 */
export default function AlbumEditPage() {
  const t = useT()
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const request = (location.state as CutRequestState | null)?.cut
  const [album, setAlbum] = useState<AlbumDetail>()
  const [error, setError] = useState('')
  const [view, setView] = useState<CaseView>('closed')
  const [freeOpen, setFreeOpen] = useState(false)
  const [slipcaseOff, setSlipcaseOff] = useState(false)
  const [autoRotate, setAutoRotate] = useState(false)
  const [orbit, setOrbit] = useState<OrbitState>(DEFAULT_ORBIT)
  const [inspector, setInspector] = useState(false)
  const [pickedDisc, setDiscNo] = useState(1)
  const [section, setSection] = useState(EDITOR_SECTIONS[0].id)

  useEffect(() => {
    let alive = true
    setAlbum(undefined)
    api
      .album(id)
      .then((d) => alive && setAlbum({ ...d, packaging: individualPackaging(d) }))
      .catch((e) => alive && setError((e as Error).message))
    document.getElementById('main-scroll')?.scrollTo({ top: 0 })
    return () => {
      alive = false
    }
  }, [id])

  // highlight the section being read
  useEffect(() => {
    if (!album) return
    const root = document.getElementById('main-scroll')
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (top) setSection(top.target.id)
      },
      { root, rootMargin: '-15% 0px -60% 0px' },
    )
    EDITOR_SECTIONS.forEach((s) => {
      const el = document.getElementById(s.id)
      if (el) io.observe(el)
    })
    return () => io.disconnect()
  }, [album])

  const changed = (next: AlbumDetail) => {
    const d = withExtraDiscs({ ...next, packaging: individualPackaging(next) })
    setAlbum(d)
    cacheEditedAlbum(d)
  }

  const selectView = (next: CaseView) => {
    if (next === 'free' && view !== 'free') {
      setFreeOpen(view === 'open')
    } else if (next !== 'free') {
      setAutoRotate(false)
    }
    setView(next)
  }

  const discNo = shownDiscNo(album?.discs, pickedDisc)
  const discIndex = Math.max(0, album?.discs.findIndex((d) => d.no === discNo) ?? 0)
  const art = useCaseArt(album, discIndex)
  const isOpen = view === 'open' || (view === 'free' && freeOpen)
  const hasSlipcase = !!art?.slipcase
  const slipOn = hasSlipcase && !slipcaseOff && !isOpen
  // switched on again, it is on the case again
  useEffect(() => setSlipcaseOff(false), [id, hasSlipcase])

  // opening goes one layer at a time: first the outer case, then the lid
  const pickView = (next: CaseView) => {
    if (next !== 'open' || !slipOn) return selectView(next)
    setSlipcaseOff(true)
    selectView('closed')
  }
  const toggleFreeLid = () => (slipOn ? setSlipcaseOff(true) : setFreeOpen((v) => !v))
  const showOpen = () => {
    if (slipOn) setSlipcaseOff(true)
    if (view === 'free') setFreeOpen(true)
    else selectView('open')
  }

  if (error) return <div className="empty">{error}</div>
  if (album && !album.canEdit) return <div className="empty">{t('library.album.noEditPermission')}</div>

  return (
    <div className="page edit-page">
      <header className="edit-head">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label={t('common.actions.back')}>
          <ArrowLeft size={18} />
        </button>
        <div className="edit-titles">
          <div className="kicker">{t('library.album.editTitle')}</div>
          <h1>{album?.name ?? albumCache.get(id)?.name ?? ' '}</h1>
          <div className="edit-artist">{album?.artist}</div>
        </div>
        <span className="spacer" />
        {album && (
          <button className="btn ghost sm" onClick={() => setInspector(true)}>
            <Rotate3d size={15} /> {t('library.album.inspectFullscreen')}
          </button>
        )}
        <button className="btn ghost sm" onClick={() => navigate(`/album/${encodeURIComponent(id)}/prints`)}>
          <Images size={15} /> {t('packaging.prints.title')}
        </button>
        <button className="btn ghost sm" onClick={() => navigate(`/cabinet?open=${encodeURIComponent(id)}`)}>
          <Archive size={15} /> {t('library.album.viewInCabinet')}
        </button>
        <button className="btn ghost sm" onClick={() => navigate(`/album/${encodeURIComponent(id)}`)}>
          <ExternalLink size={15} /> {t('library.album.albumPage')}
        </button>
      </header>

      <div className="edit-grid">
        <aside className="edit-side">
          <div className="edit-preview">
            {art && album ? (
              <JewelCase
                height={200}
                frameHeight={310}
                view={view}
                freeOpen={freeOpen}
                slipcaseOff={slipcaseOff}
                orbit={orbit}
                autoRotate={autoRotate}
                allowDragOrbit
                onOrbitChange={(next, enteredFree) => {
                  setOrbit(next)
                  if (enteredFree) {
                    setFreeOpen(view === 'open')
                    setView('free')
                  }
                }}
                art={{ ...art, frontCover: art.frontCover && sized(printedCover(album), 600) || art.frontCover }}
                title={album.name}
                discIndex={discIndex}
                playing={false}
                onDisc={(i) => album.discs[i] && setDiscNo(album.discs[i].no)}
                onTurn={(i) => album.discs[i] && setDiscNo(album.discs[i].no)}
                onLid={() => {
                  if (view === 'free') toggleFreeLid()
                  else pickView(view === 'open' ? 'closed' : 'open')
                }}
                inside={<img className="edit-inside" src={art.insideFrontCover} alt="" />}
              />
            ) : (
              <div className="skel edit-preview-skel" />
            )}
          </div>
          {art && (
            <div className="edit-spec-pill">
              {getCaseTypeLabel(art.caseType, t).name} · {art.widthMm} × {art.heightMm} × {art.thicknessMm.toFixed(1)} mm
            </div>
          )}
          <div className="edit-preview-ctl">
            <div className="seg">
              {VIEWS.map(([k, labelKey, Icon]) => (
                <button key={k} className={view === k ? 'on' : ''} onClick={() => pickView(k)}>
                  {view === k && <motion.span layoutId="ed-view-pill" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                  <Icon size={14} /> {t(labelKey)}
                </button>
              ))}
            </div>
            {art?.slipcase && (
              <button
                type="button"
                className="btn ghost sm"
                disabled={isOpen}
                title={isOpen ? t('packaging.caseActions.attachSlipcaseDisabledHint') : undefined}
                onClick={() => setSlipcaseOff((v) => !v)}
              >
                <Box size={14} /> {t(slipOn ? 'packaging.caseActions.removeSlipcase' : 'packaging.caseActions.attachSlipcase')}
              </button>
            )}
            {view === 'free' && (
              <div className="edit-orbit-tools">
                <button type="button" className={'btn ghost sm' + (freeOpen ? ' on' : '')} onClick={toggleFreeLid}>
                  {freeOpen ? <PackageOpen size={13} /> : <Package size={13} />}{' '}
                  {freeOpen ? t('packaging.caseActions.closeLid') : t('packaging.caseActions.openLid')}
                </button>
                {(['ccw', 'cw'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    className="btn ghost sm"
                    onClick={() => setOrbit((o) => rollOrbit(o, dir))}
                    aria-label={t(dir === 'cw' ? 'packaging.caseActions.rollCw' : 'packaging.caseActions.rollCcw')}
                    title={t(dir === 'cw' ? 'packaging.caseActions.rollCw' : 'packaging.caseActions.rollCcw')}
                  >
                    {dir === 'cw' ? <RotateCw size={13} /> : <RotateCcw size={13} />}
                  </button>
                ))}
                <button type="button" className={'btn ghost sm' + (autoRotate ? ' on' : '')} onClick={() => setAutoRotate((v) => !v)}>
                  <Orbit size={13} /> {t('packaging.caseActions.autoRotateShort')}
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    setAutoRotate(false)
                    setOrbit(DEFAULT_ORBIT)
                  }}
                  title={t('packaging.caseActions.resetView')}
                >
                  <RefreshCcw size={13} />
                </button>
                <button type="button" className="btn ghost sm" onClick={() => setInspector(true)} title={t('packaging.caseActions.fullscreenInspect')}>
                  <Maximize2 size={13} />
                </button>
              </div>
            )}
            {album && album.discs.length > 1 && (
              <div className="disc-pick">
                {album.discs.map((d) => (
                  <button key={d.no} className={d.no === discNo ? 'on' : ''} onClick={() => setDiscNo(d.no)}>
                    {discTag(album, d)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <nav className="edit-nav">
            {EDITOR_SECTIONS.map((s) => (
              <a
                key={s.id}
                href={'#' + s.id}
                className={section === s.id ? 'on' : ''}
                onClick={(e) => {
                  e.preventDefault()
                  document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }}
              >
                {t(s.titleKey)}
              </a>
            ))}
          </nav>
        </aside>

        <div className="edit-main">
          {album ? (
            <AlbumEditor album={album} onChanged={changed} onShowCase={showOpen} request={request} onRequested={() => navigate(location.pathname, { replace: true, state: null })} />
          ) : (
            Array.from({ length: 3 }, (_, i) => <div key={i} className="skel" style={{ height: 220, borderRadius: 16, marginBottom: 18 }} />)
          )}
        </div>
      </div>

      <AnimatePresence>
        {inspector && album && <CaseInspector album={album} initialDiscNo={discNo} onClose={() => setInspector(false)} />}
      </AnimatePresence>
    </div>
  )
}
