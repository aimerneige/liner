import { memo, useId } from 'react'

export const BEVEL_RUN_MM = 2.2

// Side elevation in mm, measured from the front panel. The flat under the
// hinge ends at the pin, well before the end of the stationary spine.
export function matingEdge(width: number, depth: number, pivotX: number) {
  const body = depth * .84
  return [
    [0, body],
    [BEVEL_RUN_MM, depth],
    [pivotX, depth],
    [pivotX + 1.35, body],
    [width, body],
  ] as const
}

// The receiving ledge is on the inset rail, behind the moving ear. Both
// elevations use the same points, including on the mirrored upper rail.
export default memo(function HingeSeat({ width, thickness, depth, pivotX }: {
  width: number
  thickness: number
  depth: number
  pivotX: number
}) {
  const id = useId()
  const edge = matingEdge(width, depth, pivotX)
  const seam = 'M' + edge.join('L')
  const body = edge[0][1]
  const support = pivotX + 4
  const ledge = depth + (thickness - depth) * .46
  const rear = `M0 ${depth}L${BEVEL_RUN_MM} ${thickness}H${support + 2}L${support + 4} ${ledge}H${width}`
  const brace = `M${support + 1} ${body}l.45 ${depth - body}h4.4l.45 ${body - depth}`
  return (
    <svg className="jc-hinge-seat" viewBox={`0 0 ${width} ${thickness}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#102334" stopOpacity=".62" />
          <stop offset=".12" stopColor="#e4f4ff" stopOpacity=".48" />
          <stop offset=".53" stopColor="#8baabc" stopOpacity=".25" />
          <stop offset=".65" stopColor="#1a3044" stopOpacity=".55" />
          <stop offset=".73" stopColor="#e5faff" stopOpacity=".55" />
          <stop offset=".91" stopColor="#304960" stopOpacity=".65" />
          <stop offset="1" stopColor="#effaff" stopOpacity=".9" />
        </linearGradient>
      </defs>
      <path d={`${seam}V${thickness}H${BEVEL_RUN_MM}L0 ${depth}Z`} fill={`url(#${id})`} />
      <path d={`${rear}V${thickness}H${BEVEL_RUN_MM}Z`} fill="#0f2338" fillOpacity=".27" />
      <path d={seam} fill="none" stroke="#102638" strokeOpacity=".68" strokeWidth=".2" strokeLinejoin="round" />
      <g fill="none" stroke="#edfcff" strokeOpacity=".53" strokeWidth=".12" strokeLinejoin="round">
        <path d={rear} />
        <path d={`M${support} ${body}v${depth - body}h${width - support}`} />
        <path d={brace} fill="#172b3e" fillOpacity=".19" />
        <circle cx={support + 3.65} cy={(depth + body) / 2} r={Math.min(.79, (depth - body) * .46)} />
      </g>
    </svg>
  )
})
