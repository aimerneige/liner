import { memo, useId, type CSSProperties } from 'react'
import { BOOKLET_TAB_DIAMETER_MM } from '../packaging/album'

const RADIUS = BOOKLET_TAB_DIAMETER_MM / 2
/** how far a tab reaches over the booklet from the side wall */
const REACH_MM = 4.7
const OUTLINE = `M${-RADIUS} 0A${RADIUS} ${REACH_MM} 0 0 0 ${RADIUS} 0Z`

// The rim of the half round in flat facets, from the left shoulder to the right.
const FACETS = 7
const point = (i: number) => [-RADIUS * Math.cos((i / FACETS) * Math.PI), REACH_MM * Math.sin((i / FACETS) * Math.PI)]
const rim = Array.from({ length: FACETS }, (_, i) => {
  const [x, y] = point(i)
  const [x2, y2] = point(i + 1)
  const angle = Math.atan2(y2 - y, x2 - x)
  return {
    left: `calc(var(--mm) * ${x})`,
    top: `calc(var(--mm) * ${y})`,
    width: `calc(var(--mm) * ${Math.hypot(x2 - x, y2 - y)})`,
    transform: `rotateZ(${angle}rad) rotateX(-90deg)`,
    // the light comes from the upper left, as on the rest of the case
    '--lit': (.5 + .5 * Math.cos(angle - Math.PI * .2)).toFixed(2),
  } as CSSProperties
})

/**
 * The four half-round tabs that hold the booklet. Each is a solid shelf moulded
 * onto the side wall, right behind the slot its mould core left there; the
 * booklet slides in between the tabs and the front panel.
 */
export const BookletTabs = memo(function BookletTabs() {
  const id = useId()
  return (
    <div className="jc-tabs" data-mesh="bookletTabs" aria-hidden="true">
      <svg width="0" height="0">
        <defs>
          <linearGradient id={id} x1="0" x2=".8" y2="1">
            <stop stopColor="#f2fdff" stopOpacity=".42" />
            <stop offset=".3" stopColor="#dff2fb" stopOpacity=".12" />
            <stop offset=".46" stopColor="#fff" stopOpacity=".5" />
            <stop offset=".58" stopColor="#d8ecf7" stopOpacity=".1" />
            <stop offset="1" stopColor="#0c1b2b" stopOpacity=".22" />
          </linearGradient>
        </defs>
      </svg>
      {['tl', 'tr', 'bl', 'br'].map((place) => (
        <i key={place} className={'jc-tab ' + place}>
          {['under', 'over'].map((face) => (
            <svg key={face} className={'jc-tab-face ' + face} viewBox={`${-RADIUS - .3} 0 ${2 * RADIUS + .6} ${REACH_MM + .3}`}>
              <path d={OUTLINE} fill={`url(#${id})`} stroke="#f4fdff" strokeOpacity=".8" strokeWidth=".22" />
              {/* the fillet along the wall */}
              <path d={`M${-RADIUS} .32H${RADIUS}`} stroke="#0d2032" strokeOpacity=".45" strokeWidth=".5" />
            </svg>
          ))}
          {rim.map((style, i) => <i key={i} className="jc-tab-rim" style={style} />)}
        </i>
      ))}
    </div>
  )
})
