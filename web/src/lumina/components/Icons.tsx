import type { CSSProperties, SVGProps } from 'react'
import type { StyleDef } from '../styles/registry'

/** A style's flat line glyph, stroked in its accent colour unless `plain` (then it takes the text colour). */
export const StyleLogo = ({ style, plain }: { style: StyleDef; plain?: boolean }) => (
  <span className="style-logo" data-style={style.id} style={plain ? undefined : ({ '--style-color': style.color } as CSSProperties)}>
    <style.icon strokeWidth={1.75} aria-hidden />
  </span>
)

const S = (p: SVGProps<SVGSVGElement>) => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...p}
  />
)

export const IPlay = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
    <path d="M7.5 4.8v14.4c0 .9 1 1.4 1.7.9l11-7.2c.7-.4.7-1.4 0-1.8l-11-7.2c-.7-.5-1.7 0-1.7.9z" />
  </svg>
)
export const IPause = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
    <rect x="6" y="4.5" width="4" height="15" rx="1.2" />
    <rect x="14" y="4.5" width="4" height="15" rx="1.2" />
  </svg>
)
export const IPrev = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
    <path d="M6 5h2v14H6zM19 6.2v11.6c0 .8-.9 1.3-1.6.8L9.6 13c-.6-.5-.6-1.4 0-1.9l7.8-5.7c.7-.5 1.6 0 1.6.8z" />
  </svg>
)
export const INext = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
    <path d="M16 5h2v14h-2zM5 6.2v11.6c0 .8.9 1.3 1.6.8l7.8-5.6c.6-.5.6-1.4 0-1.9L6.6 5.4C5.9 4.9 5 5.4 5 6.2z" />
  </svg>
)
export const ISettings = () => (
  <S>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </S>
)
export const IList = () => (
  <S>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <circle cx="4.5" cy="6" r="1" fill="currentColor" />
    <circle cx="4.5" cy="12" r="1" fill="currentColor" />
    <circle cx="4.5" cy="18" r="1" fill="currentColor" />
  </S>
)
export const ILyrics = () => (
  <S>
    <path d="M4 5h16v11H9l-5 4z" />
    <path d="M8 9h8M8 12h5" />
  </S>
)
export const IBooklet = () => (
  <S>
    <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H10a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4.5A2.5 2.5 0 0 0 2 19.5z" />
    <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H14a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h5.5a2.5 2.5 0 0 1 2.5 2.5z" />
  </S>
)
export const IFull = () => (
  <S>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </S>
)
export const IExitFull = () => (
  <S>
    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
  </S>
)
export const ITrans = () => (
  <S>
    <path d="M3 5h9M7.5 3v2M5 5c0 4 3 7 6 8M10 5c0 4-3 7-6 8" />
    <path d="M13 21l4-10 4 10M14.5 17.5h5" />
  </S>
)
export const IVolume = ({ muted }: { muted?: boolean }) => (
  <S>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none" />
    {muted ? <path d="M16 9l5 6M21 9l-5 6" /> : <path d="M15.5 9a4.5 4.5 0 010 6M18 6.5a8 8 0 010 11" />}
  </S>
)
export const IPalette = () => (
  <S>
    <path d="M12 3a9 9 0 100 18c1.1 0 1.6-.8 1.6-1.6 0-1.3-1-1.5-1-2.6 0-.9.7-1.6 1.6-1.6H17a4 4 0 004-4c0-4.5-4-8.2-9-8.2z" />
    <circle cx="7.5" cy="11" r="1.2" fill="currentColor" />
    <circle cx="10" cy="7" r="1.2" fill="currentColor" />
    <circle cx="15" cy="7.5" r="1.2" fill="currentColor" />
  </S>
)
export const IClose = () => (
  <S>
    <path d="M6 6l12 12M18 6L6 18" />
  </S>
)
export const IUpload = () => (
  <S>
    <path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />
  </S>
)
export const IHelp = () => (
  <S>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 015 0c0 1.7-2.5 2-2.5 4M12 17h.01" />
  </S>
)
export const ITrash = () => (
  <S>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
  </S>
)
export const ISparkle = () => (
  <S>
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />
  </S>
)
