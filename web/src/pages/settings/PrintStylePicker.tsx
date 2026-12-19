import { DiscLabel } from '../../components/DiscLabel'
import { useMemo } from 'react'
import { useT } from '../../i18n'
import { caseArt } from '../../packaging/caseArt'
import { getArtworkStyleLabel, getThemeLabel } from '../../packaging/labels'
import { artworkThemes } from '../../packaging/motifs'
import { ARTWORK_STYLES, type ArtworkStyle } from '../../packaging/types'

/** The print styles, each shown on the back cover and disc of the same made-up album. */
export function PrintStylePicker({ value, onChange }: { value: ArtworkStyle; onChange: (style: ArtworkStyle) => void }) {
  const t = useT()
  const samples = useMemo(() => {
    const tracks = artworkThemes.slice(0, 8).map((theme, i) => ({ id: theme, title: getThemeLabel(theme, t), duration: `${3 + (i * 2) % 4}:${10 + i * 5}` }))
    return ARTWORK_STYLES.map((artworkStyle) => {
      const name = getArtworkStyleLabel(artworkStyle, t)
      const art = caseArt({
        id: artworkStyle, title: name, artist: 'Liner', year: 0, genre: '', coverUrl: '', color: '#365c78', ink: '#f1efdf', artworkStyle,
        artworkPattern: 'seigaiha', shelfId: '', order: 0, tracks, discs: [{ id: '1', tracks }],
      }, 0, null)
      return { artworkStyle, name, back: art.backInlay, disc: art.discLabel }
    })
  }, [t])
  return (
    <div className="print-styles">
      {samples.map(({ artworkStyle, name, back, disc }) => (
        <button key={artworkStyle} className={artworkStyle === value ? 'on' : ''} aria-pressed={artworkStyle === value} onClick={() => onChange(artworkStyle)}>
          <span className="print-sample">
            <DiscLabel className="print-disc" art={disc} />
            <img src={back} alt="" draggable={false} />
          </span>
          {name}
        </button>
      ))}
    </div>
  )
}
