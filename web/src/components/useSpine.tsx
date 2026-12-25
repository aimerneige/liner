import { useEffect, useMemo, useState, type CSSProperties, type RefObject } from 'react'
import { shelfCopy, type Album } from '../api/client'
import { hasCaseColor, sampleCaseColor } from '../lib/caseColor'
import { usePrintStyle } from '../lib/printStyle'
import { spineArt } from '../packaging/caseArt'
import { caseColors, packAlbum } from '../packaging/liner'
import { panelBackground } from '../packaging/sheets'
import { SpinePaper } from './SpinePaper'

/** Lazily derive a spine colour from the cover the first time it scrolls into view. */
export function useSpineColor(album: Album, ref: RefObject<HTMLElement | null>) {
  const [c, setC] = useState<{ color: string; ink: string }>(() => caseColors(album))
  const styled = hasCaseColor(album)
  useEffect(() => setC(caseColors(album)), [album])
  useEffect(() => {
    if (styled || !album.coverUrl || !ref.current) return
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      const sampled = await sampleCaseColor(album)
      if (sampled) setC(sampled) // else keep the hash colour
    })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [album, styled, ref])
  return c
}

/** How much shelf a case takes, in mm: its thickness, with a paper outer case's walls. */
export function caseThicknessMm(album: Album) {
  const art = spineArt(packAlbum(album))
  return art.thicknessMm + (art.slipcase ? art.slipcase.wallMm * 2 : 0)
}

/** The spine of an unfolded strip. Of a scan only that part is loaded, once it scrolls into view. */
function SpineStrip({ url, from, to, className, style }: { url: string; from: number; to: number; className: string; style?: CSSProperties }) {
  const copy = shelfCopy(url, from, to)
  if (copy) return <img className={className} style={style} src={copy} loading="lazy" alt="" draggable={false} />
  return <span className={className} style={{ ...style, ...panelBackground(url, from, to) }} />
}

/** What a case shows of itself between others, on the shelf or in a box. */
export function useSpine(album: Album, ref: RefObject<HTMLElement | null>) {
  const colors = useSpineColor(album, ref)
  // the outward side as on the case: the insert's spine fold (uploaded or generated)
  // and, with an OBI, the strip's middle panel over it
  const fallback = usePrintStyle((s) => s.style)
  const art = useMemo(() => {
    const pack = packAlbum({ ...album, ...colors })
    return spineArt({ ...pack, artworkStyle: pack.artworkStyle ?? fallback })
  }, [album, colors, fallback])
  // a paper outer case hides the spine fold; an OBI goes around the outer case
  const slip = art.slipcase
  const obi = art.obi
  // One put on the other way round turns the case: its opening edge faces out,
  // seen through the open side of an outer case.
  const turned = !!obi?.reversed
  const obiMm = obi ? obi.backMm + obi.depthMm + obi.frontMm : 1
  const thickMm = art.thicknessMm + (slip ? slip.wallMm * 2 : 0)
  const paper = !slip ? art.spinePaper : turned ? (art.spinePaper * art.thicknessMm) / thickMm : 1
  const face = (
    <>
      {turned && slip && <span className="spine-slip-edge" style={{ background: slip.color }} />}
      {turned && (slip || !art.hasPlasticShell) && (
        <span className="spine-mouth" style={{ '--case-bg': colors.color, insetInline: `${((slip?.wallMm ?? 0) / thickMm) * 100}%` } as CSSProperties}>
          {!art.hasPlasticShell && <span className={art.caseType === 'digipak' ? 'jc-digipak-sandwich' : 'jc-sleeve-mouth'} />}
        </span>
      )}
      {(!turned || art.hasPlasticShell) && <SpinePaper art={art} side={turned ? 'right' : 'left'} className="spine-paper" shelf />}
      {!turned && slip?.url && <SpineStrip url={slip.url} from={slip.folds[0]} to={slip.folds[1]} className="spine-obi spine-slip" />}
      {obi && (
        <SpineStrip
          url={obi.url}
          from={obi.backMm / obiMm}
          to={(obi.backMm + obi.depthMm) / obiMm}
          className="spine-obi"
          style={{ top: `${((125 - obi.heightMm) / 250) * 100}%`, height: `${(obi.heightMm / 125) * 100}%` }}
        />
      )}
      <span className="spine-gloss" />
    </>
  )
  const vars = {
    '--thick-mm': thickMm,
    '--sbg': colors.color,
    '--sink': colors.ink,
    '--paper': `${paper * 100}%`,
    '--paper-f': paper,
  } as CSSProperties
  return { thickMm, caseType: art.caseType, vars, face }
}
