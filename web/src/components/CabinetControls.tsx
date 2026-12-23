import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { printedCover, sized, type Album } from '../api/client'
import { useT } from '../i18n'
import type { BoxEntry } from '../lib/shelf'
import { boxArtist, boxCover } from './BoxPrint'
import { DigitalMark } from './DigitalMark'
import './cabinet-finish.css'

type Root = RefObject<HTMLDivElement | null>

// One preview for the collection. Use the slot for hit testing so the movement
// of the plastic case itself doesn't cause an enter/leave feedback loop.
// Without boxes it looks into one, where the names often differ only at the end.
export function ShelfLens({ root, albums, boxes }: { root: Root; albums: Album[]; boxes?: BoxEntry[] }) {
  const t = useT()
  const [peek, show] = useState<{ album: Album; box?: BoxEntry; left: number; top: number; thickness: string }>()
  useEffect(() => {
    const shelf = root.current
    if (!shelf) return
    let timer = 0
    let active: HTMLElement | null = null
    function hide() {
      window.clearTimeout(timer)
      active?.removeAttribute('data-peek')
      active = null
      show(undefined)
    }
    function inspect(event: PointerEvent | FocusEvent) {
      if ('pointerType' in event && event.pointerType === 'touch') return
      preview((event.target as Element).closest<HTMLElement>('.spine-slot'), event.type === 'focusin' ? 0 : 140)
    }
    function preview(slot: HTMLElement | null, delay: number) {
      if (slot === active) return
      hide()
      if (!slot) return
      const button = slot.querySelector<HTMLButtonElement>('[data-spine]')
      if (!button || (delay === 0 && !button.matches(':focus-visible'))) return
      active = slot
      slot.dataset.peek = ''
      timer = window.setTimeout(() => {
        const box = boxes?.find(b => b.id === button.dataset.spine)
        const album = box ? boxCover(box) : albums.find(a => a.id === button.dataset.spine)
        if (!album || !slot.isConnected) return
        const r = slot.getBoundingClientRect()
        const w = Math.min(252, window.innerWidth - 24)
        const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2))
        const top = r.top > 124 ? r.top - 112 : Math.min(window.innerHeight - 96, r.bottom + 12)
        const thickness = Number(slot.style.getPropertyValue('--thick-mm')).toFixed(1)
        show({ album, box, left, top, thickness })
      }, delay)
    }

    // Slide along the shelf to see previews, release on a case to open it.
    // Vertical scrolling cancels the pointer; arrangement owns its own gestures.
    let finger: { id: number; x: number } | undefined
    let browsing = false
    function touchDown(e: PointerEvent) {
      browsing = false
      if (e.pointerType !== 'touch' || !e.isPrimary) return
      const slot = (e.target as Element).closest<HTMLElement>('.spine-slot')
      if (!slot) return
      finger = { id: e.pointerId, x: e.clientX }
      // Avoid moving the spine on a quick tap before the case animation.
      timer = window.setTimeout(() => preview(slot, 1), 240)
    }
    function touchMove(e: PointerEvent) {
      if (!finger || finger.id !== e.pointerId) return
      if (Math.abs(e.clientX - finger.x) > 9) browsing = true
      if (browsing && !active) window.clearTimeout(timer)
      if (browsing) preview(document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.spine-slot') ?? null, 1)
    }
    function touchEnd(e: PointerEvent) {
      if (finger?.id !== e.pointerId) return
      finger = undefined
      hide()
      if (browsing && e.type === 'pointerup') {
        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-spine]')
        if (target && shelf?.contains(target)) target.click()
      }
    }
    // Touch capture would otherwise also click the first spine after swiping.
    function suppressClick(e: MouseEvent) {
      if (browsing && e.detail) {
        e.preventDefault()
        e.stopPropagation()
        browsing = false
      }
    }
    function browse(event: KeyboardEvent) {
      if (event.key === 'Escape') return hide()
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const button = (event.target as Element).closest<HTMLElement>('[data-spine]')
      if (!button || !shelf) return
      if (event.key === ' ') event.stopPropagation()
      if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      // spines across every shelf and pile, in shelf order
      const all = [...shelf.querySelectorAll<HTMLElement>('[data-spine]')]
      const i = all.indexOf(button)
      let next = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : i
      if (event.key === 'ArrowLeft') next--
      if (event.key === 'ArrowRight') next++
      // Fatboxes, paper sleeves and piles of flat cases take very different
      // room: go to the nearest spine above or below, without assuming a grid.
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1
        const r = button.getBoundingClientRect()
        const x = r.left + r.width / 2
        const y = r.top + r.height / 2
        let best = Infinity
        for (let j = 0; j < all.length; j++) {
          const c = all[j].getBoundingClientRect()
          // only what lies wholly below (above): not the rest of this shelf or pile
          if (j === i || (step > 0 ? c.top < r.bottom - 1 : c.bottom > r.top + 1)) continue
          const dy = (c.top + c.height / 2 - y) * step
          const score = dy + 2 * Math.max(0, Math.abs(c.left + c.width / 2 - x) - c.width / 2)
          if (score < best) {
            best = score
            next = j
          }
        }
      }
      all[next]?.focus()
    }
    shelf.addEventListener('pointerover', inspect)
    shelf.addEventListener('click', suppressClick, true)
    shelf.addEventListener('pointercancel', touchEnd, true)
    shelf.addEventListener('pointerup', touchEnd, true)
    shelf.addEventListener('pointermove', touchMove, true)
    shelf.addEventListener('pointerdown', touchDown, true)
    shelf.addEventListener('pointerleave', hide)
    shelf.addEventListener('focusin', inspect)
    shelf.addEventListener('focusout', hide)
    shelf.addEventListener('keydown', browse)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      hide()
      shelf.removeEventListener('pointerover', inspect)
      shelf.removeEventListener('click', suppressClick, true)
      shelf.removeEventListener('pointercancel', touchEnd, true)
      shelf.removeEventListener('pointerup', touchEnd, true)
      shelf.removeEventListener('pointermove', touchMove, true)
      shelf.removeEventListener('pointerdown', touchDown, true)
      shelf.removeEventListener('pointerleave', hide)
      shelf.removeEventListener('focusin', inspect)
      shelf.removeEventListener('focusout', hide)
      shelf.removeEventListener('keydown', browse)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [root, albums, boxes])
  if (!peek) return null
  const { album, box, left, top, thickness } = peek
  const src = sized(box?.image ?? printedCover(album), 180)
  return createPortal(
    <div className={'cab-lens' + (boxes ? '' : ' boxed')} aria-hidden="true" style={{ left, top }}>
      {src && <img key={src} src={src} alt="" />}
      {box ? <div>
        <strong>{box.name || t('library.cabinet.box')}</strong>
        <span>{boxArtist(box)}</span>
        {t('library.cabinet.count', { count: box.albums.length })}
      </div> : <div>
        <strong>{album.name}</strong>
        <span>{album.artist}</span>
        {album.digital && <DigitalMark icon />}{album.year ? album.year + ' · ' : ''}{thickness} mm
      </div>}
    </div>, document.body,
  )
}

// The same frame is measured for presets and free orbit. The toolbar has
// its own row, so showing its controls never moves or resizes the case.
export function useCaseSize(root: Root) {
  const [size, resize] = useState({ height: 0, faceZoom: 1, frameHeight: 0 })
  useLayoutEffect(() => {
    const frame = root.current?.parentElement
    if (!frame) return
    const measure = () => {
      const frameHeight = frame.clientHeight
      const height = Math.max(60, Math.floor(Math.min(480, frameHeight / 1.25, frame.clientWidth / 2.44)))
      const faceZoom = Math.max(1, Math.min(1.65, frameHeight / (height * 1.32)))
      resize({ height, faceZoom, frameHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [root])
  return size
}
