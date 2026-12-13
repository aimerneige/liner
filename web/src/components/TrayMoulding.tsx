import { memo, useId } from 'react'

// All paths are in mm, centred on the disc. Each quarter of the raised deck
// ends short of the vertical diameter, leaving room to lift the disc by its edge.
// Half-round clearance opposite each lid tab, plus the tray clips.
const deck = 'M-61.8 0 V-60.8 H-57 v1 h5 v-1 H-46 a6 5 0 0 0 12 0 H-20 V-57.74 A61.1 61.1 0 0 0 -61.1 0 Z'
const corners = ['scale(1 1)', 'scale(-1 1)', 'scale(1 -1)', 'scale(-1 -1)']
const teeth = Array.from({ length: 12 }, (_, i) => i * 30)

export const TrayRim = memo(function TrayRim({ flip }: { flip: boolean }) {
  const id = useId()
  return (
    <svg className="jc-tray-ring" data-mesh="trayRim" aria-hidden="true" viewBox="-62.5 -62.5 125 125">
      <defs>
        <linearGradient id={id + '-bevel'} x2="0.75" y2="1">
          <stop stopColor="#f7ffff" stopOpacity=".78" />
          <stop offset=".28" stopColor="#a7bfcc" stopOpacity=".22" />
          <stop offset=".53" stopColor="#111821" stopOpacity=".7" />
          <stop offset=".78" stopColor="#e7faff" stopOpacity=".53" />
          <stop offset="1" stopColor="#fff" stopOpacity=".18" />
        </linearGradient>
        <g id={id + '-corner'} strokeLinejoin="round">
          {flip ? (
            <>
              {/* Rounded triangular reliefs and a thin continuous lip on a swing tray. */}
              <path d="M-61 0 A61 61 0 0 1 0 -61" stroke={`url(#${id}-bevel)`} strokeWidth=".62" fill="none" />
              <path d="M-55 -29 Q-61 -29 -60 -40 Q-59 -60 -38 -60 Q-26 -60 -31 -54 A63 63 0 0 0 -54 -31 Z"
                fill="#0f1b2a17" stroke={`url(#${id}-bevel)`} strokeWidth=".55" />
              <path d="M-26 -61.4 H-15 V-59.6 H-26Z" fill={`url(#${id}-bevel)`} />
            </>
          ) : (
            <>
              <path d={deck}
                fill="var(--tray-plastic)" stroke="#060f1a" strokeOpacity=".66" strokeWidth=".65" />
              <path d={deck}
                fill={`url(#${id}-bevel)`} fillOpacity=".2" stroke={`url(#${id}-bevel)`} strokeWidth=".45" />
              <path d="M-20 -57.74 A61.1 61.1 0 0 0 -61.1 0" fill="none" stroke="#030912" strokeOpacity=".54" strokeWidth="1.12" />
              <path d="M-20 -58.2 A61.55 61.55 0 0 0 -61.55 0 M-45 -60.8 a5 4 0 0 0 10 0"
                fill="none" stroke={`url(#${id}-bevel)`} strokeWidth=".62" />
              <path d="M-59 -60 h5 v.9 h-5 Z M-49 -60 v5 h.75 v-5 Z" fill={`url(#${id}-bevel)`} stroke="#0005" strokeWidth=".28" />
              <circle cx="-57" cy="-57" r="1.1" fill="none" stroke={`url(#${id}-bevel)`} strokeWidth=".32" />
            </>
          )}
        </g>
      </defs>
      {corners.map(transform => <use key={transform} href={'#' + id + '-corner'} transform={transform} />)}
    </svg>
  )
})

// The broad support sits under the transparent clamp area. Only the sprung
// ends protrude through the 15 mm hole, leaving an open star between them.
export const HubSeat = memo(function HubSeat() {
  return (
    <svg className="jc-hub-seat" viewBox="-16 -16 32 32" aria-hidden="true">
      <circle r="15" fill="var(--tray-plastic)" stroke="#0007" strokeWidth=".65" />
      <circle r="14.6" fill="none" stroke="var(--hub-glint)" strokeWidth=".36" />
      <circle r="13.5" fill="none" stroke="#05081566" strokeWidth=".28" />
      {teeth.map(deg => (
        <path key={deg} transform={`rotate(${deg})`} d="M-1 0 L-1.18 -10.8 a1.18 1.18 0 0 1 2.36 0 L1 0"
          stroke="var(--hub-glint)" strokeWidth=".25" fill="#050a1599" />
      ))}
    </svg>
  )
})

export const CenterHub = memo(function CenterHub() {
  const id = useId()
  return (
    <svg className="jc-tray-hub" data-mesh="centerHub" viewBox="-8 -8 16 16" aria-hidden="true">
      <defs>
        <linearGradient id={id + '-tip'} x2="0" y2="1">
          <stop stopColor="#03070e" stopOpacity=".8" />
          <stop offset=".28" stopColor="#fff" stopOpacity=".66" />
          <stop offset=".44" stopColor="#fff" stopOpacity=".08" />
          <stop offset=".83" stopColor="#04070f" stopOpacity=".41" />
          <stop offset="1" stopColor="#f4ffff" stopOpacity=".52" />
        </linearGradient>
        <g id={id + '-tooth'}>
          <path d="M-1.59 -7.1 Q0 -8.1 1.59 -7.1 L.94 -4.12 Q0 -3.67 -.94 -4.12Z"
            fill="var(--tray-tooth)" stroke="#020617a8" strokeWidth=".24" />
          <path d="M-1.5 -7 Q0 -7.92 1.5 -7 L.88 -4.15 H-.88Z" fill={`url(#${id}-tip)`} />
          <path d="M-1.26 -6.6 L-.8 -4.42" stroke="var(--hub-glint)" strokeWidth=".23" />
        </g>
      </defs>
      <circle r="7.48" fill="#070d1666" />
      {teeth.map(deg => <use key={deg} href={'#' + id + '-tooth'} transform={`rotate(${deg})`} />)}
    </svg>
  )
})
