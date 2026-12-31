import { useEffect } from 'react'

const DELAY = 450
const GAP = 8
const MARGIN = 8

let dismiss = () => {}
/** Takes the tooltip away where the pointer it follows is hidden: nothing is pointed at any more. */
export const hideTooltip = () => dismiss()

/**
 * Draws every `title` as Liner's own tooltip. While the mouse is over an element
 * its title is emptied, which keeps the browser's tooltip away, and the text is
 * held in data-tip; both are put back on leaving. Mounted once.
 */
export function TooltipHost() {
  useEffect(() => {
    let owner: Element | null = null
    let timer = 0
    let tip: HTMLDivElement | null = null
    let named = false
    let shown = false

    const hide = () => {
      clearTimeout(timer)
      tip?.remove()
      tip = null
      shown = false
    }

    const place = () => {
      if (!owner?.isConnected) return release()
      const text = owner.getAttribute('data-tip')
      if (!text) return hide()
      if (!tip) {
        tip = document.createElement('div')
        tip.className = 'ui-tooltip'
        tip.setAttribute('role', 'tooltip')
        if (owner.closest('.np, .bk, .ed-lightbox, .ui-dark')) tip.classList.add('ui-dark')
        // a modal <dialog> is above everything outside it
        ;(owner.closest('dialog[open]') ?? document.body).appendChild(tip)
      }
      tip.textContent = text
      const r = owner.getBoundingClientRect()
      const w = tip.offsetWidth
      const h = tip.offsetHeight
      const above = r.top - GAP - h
      const top = above >= MARGIN ? above : Math.min(r.bottom + GAP, window.innerHeight - h - MARGIN)
      tip.style.left = `${Math.max(MARGIN, Math.min(r.left + (r.width - w) / 2, window.innerWidth - w - MARGIN))}px`
      tip.style.top = `${Math.max(MARGIN, top)}px`
      shown = true
    }

    const take = () => {
      const title = owner?.getAttribute('title')
      if (!owner || !title) return false
      owner.setAttribute('data-tip', title)
      // an icon button may have no other name
      if (named || (!owner.hasAttribute('aria-label') && !owner.textContent?.trim())) {
        owner.setAttribute('aria-label', title)
        named = true
      }
      owner.setAttribute('title', '')
      return true
    }

    // React may change or drop the title while it is held
    const watch = new MutationObserver(() => {
      if (!owner) return
      const title = owner.getAttribute('title')
      if (title === '') return
      if (title === null) {
        owner.removeAttribute('data-tip')
        hide()
      } else if (take() && shown) place()
    })

    function release() {
      watch.disconnect()
      hide()
      if (!owner) return
      const text = owner.getAttribute('data-tip')
      if (text && owner.getAttribute('title') === '') owner.setAttribute('title', text)
      owner.removeAttribute('data-tip')
      if (named) owner.removeAttribute('aria-label')
      named = false
      owner = null
    }

    const over = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const t = e.target instanceof Element ? e.target : null
      if (owner && t && owner.contains(t) && !t.closest('[title]:not([title=""])')) return
      release()
      const el = t?.closest('[title]')
      if (!el?.getAttribute('title')) return
      owner = el
      take()
      watch.observe(el, { attributes: true, attributeFilter: ['title'] })
      timer = window.setTimeout(place, DELAY)
    }
    const out = (e: PointerEvent) => {
      if (!e.relatedTarget) release()
    }

    dismiss = hide
    document.addEventListener('pointerover', over, true)
    document.addEventListener('pointerout', out, true)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('scroll', hide, true)
    window.addEventListener('blur', release)
    return () => {
      release()
      dismiss = () => {}
      document.removeEventListener('pointerover', over, true)
      document.removeEventListener('pointerout', out, true)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', hide, true)
      document.removeEventListener('scroll', hide, true)
      window.removeEventListener('blur', release)
    }
  }, [])
  return null
}
