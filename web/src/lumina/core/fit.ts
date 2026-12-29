/** Fit the whole lyric (including backing vocals and captions), not just the
 * lead. Change the local type scale so text can reflow at the full width. */
function fitLyricBlock(block: HTMLElement, height: number) {
  block.style.removeProperty('--scale')
  if (height <= 0 || block.offsetHeight <= height) return
  let high = parseFloat(getComputedStyle(block).getPropertyValue('--scale')) || 1
  let low = 0
  for (let i = 0; i < 7; i++) {
    const scale = (low + high) / 2
    block.style.setProperty('--scale', String(scale))
    if (block.offsetHeight > height) high = scale
    else low = scale
  }
  block.style.setProperty('--scale', String(Math.max(0.1, low)))
}

/** Observe the fixed area, not the content whose size we just changed. */
export function observeLyricFit(block: HTMLElement, fraction = 1, area = block.parentElement!, afterFit?: () => void) {
  let width = 0
  let height = 0
  const fit = () => {
    width = area.clientWidth
    height = area.clientHeight
    fitLyricBlock(block, height * fraction)
    afterFit?.()
  }
  fit()
  const observer = new ResizeObserver(() => {
    if (width !== area.clientWidth || height !== area.clientHeight) fit()
  })
  observer.observe(area)
  document.fonts.addEventListener('loadingdone', fit)
  return () => {
    observer.disconnect()
    document.fonts.removeEventListener('loadingdone', fit)
    block.style.removeProperty('--scale')
  }
}
