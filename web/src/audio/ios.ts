/**
 * iOS suspends an AudioContext as soon as its page is in the background, and
 * an <audio> element connected to one falls silent with it. Every browser
 * there is WebKit. So songs play from the bare element on iOS, and WebAudio is
 * only set up for the KTV style's karaoke, which cannot do without.
 *
 * The price: visuals move to a simulated spectrum, and the volume is the
 * device's own (iOS ignores an element's), so Liner can only mute.
 */
export function isIOS(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): boolean {
  // an iPad says it is a Mac, but no Mac has a touch screen
  return /iPhone|iPod|iPad/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
}

export const plainPlayback = isIOS(navigator)
