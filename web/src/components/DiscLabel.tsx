import { useEffect, useId } from 'react'
import type { DiscArtwork } from '../packaging/types'
import { clip, textWidth } from '../packaging/typeset'
import { loadFamilies } from '../lumina/core/webFonts'

function Marker({ value, y, size, tilt }: { value: string; y: number; size: number; tilt: number }) {
  const line = clip(value.trim(), 19, 385, true)
  const fontSize = Math.min(size, 385 / Math.max(1, textWidth(line, 1, true)))
  return (
    <text transform={`translate(300 ${y}) rotate(${tilt}) skewX(-6)`} fontSize={fontSize}
      fontFamily="Caveat, Ma Shan Zheng, Klee One, KaiTi, cursive" fontWeight="700" fill="#172d63">
      {line}
    </text>
  )
}

/** Keep the lettering inline so it can use the app's locally hosted handwriting fonts. */
export function DiscLabel({ art, className }: { art: DiscArtwork; className?: string }) {
  if (typeof art === 'string') return <img className={className} data-mesh="discLabel" src={art} alt="" draggable={false} />
  return <Recordable art={art} className={className} />
}

function Recordable({ art, className }: { art: Exclude<DiscArtwork, string>; className?: string }) {
  const id = useId()
  useEffect(() => loadFamilies(['Caveat', 'Ma Shan Zheng', 'Klee One', 'Inter']), [])
  return (
    <svg className={className} data-mesh="discLabel" data-print="cd-r" viewBox="0 0 600 600" aria-hidden="true" textAnchor="middle">
      <defs>
        <linearGradient id={id} x2="1" y2=".45">
          <stop stopColor="#a5b9bf" />
          <stop offset=".26" stopColor="#f6f8f3" />
          <stop offset=".51" stopColor="#c9d5d9" />
          <stop offset=".76" stopColor="#f7f6ed" />
          <stop offset="1" stopColor="#afc1ca" />
        </linearGradient>
      </defs>
      <circle cx="300" cy="300" r="184" fill="none" stroke={`url(#${id})`} strokeWidth="212" />
      <g fill="none" stroke="#557380">
        <circle cx="300" cy="300" r="276" strokeWidth="4" />
        <circle cx="300" cy="300" r="268" />
        <circle cx="300" cy="300" r="85" />
        <path d="M87 190H513 M102 462H498" opacity=".6" />
      </g>
      <g fill="#415e6c" fontFamily="Inter, Arial, sans-serif" fontWeight="700">
        <text x="143" y="307" fontSize="36" fontStyle="italic">CD-R</text>
        <text x="457" y="295" fontSize="22">700 MB</text>
        <text x="457" y="316" fontSize="14" letterSpacing="2">80 MIN</text>
        <text x="300" y="523" fontSize="14" letterSpacing="3">{art.no ? `DISC ${art.no}` : 'RECORDABLE'}</text>
      </g>
      <Marker value={art.title} y={171} size={66} tilt={-4} />
      <Marker value={art.artist} y={448} size={50} tilt={-2} />
    </svg>
  )
}
