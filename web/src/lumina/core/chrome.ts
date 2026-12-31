/**
 * What Now Playing tells the scenes about its controls. While they are hidden
 * the pointer is hidden with them, so a scene behaves as if it had left: no
 * hover, no camera following it. The touch that brings the controls back is
 * not also a touch on a lyric.
 */
export const chrome = { hidden: false, waking: false }
