import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { sized, type Album } from '../api/client'
import './cabinet-finish.css'

type Root = RefObject<HTMLDivElement | null>

// One preview for the collection. Use the slot for hit testing so the movement
// of the plastic case itself doesn't cause an enter/leave feedback loop.
export function ShelfLens({ root, albums }: { root: Root; albums: Album[] }) {
  const [peek, show] = useState<{ album: Album; left: number; top: number; thickness: string }>()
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
      const slot = (event.target as Element).closest<HTMLElement>('.spine-slot')
      if (slot === active) return
      hide()
      if (!slot) return
      const button = slot.querySelector<HTMLButtonElement>('[data-spine]')
      if (!button || (event.type === 'focusin' && !button.matches(':focus-visible'))) return
      active = slot
      slot.dataset.peek = ''
      timer = window.setTimeout(() => {
        const album = albums.find(a => a.id === button.dataset.spine)
        if (!album || !slot.isConnected) return
        const r = slot.getBoundingClientRect()
        const w = Math.min(252, window.innerWidth - 24)
        const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2))
        const top = r.top > 124 ? r.top - 112 : Math.min(window.innerHeight - 96, r.bottom + 12)
        const thickness = Number(slot.style.getPropertyValue('--thick-mm')).toFixed(1)
        show({ album, left, top, thickness })
      }, event.type === 'focusin' ? 0 : 140)
    }
    function browse(event: KeyboardEvent) {
      if (event.key === 'Escape') return hide()
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const button = (event.target as Element).closest<HTMLElement>('[data-spine]')
      if (!button || !shelf) return
      const slot = button.parentElement!
      const row = slot.parentElement!
      const i = Array.prototype.indexOf.call(row.children, slot)
      if (event.key === ' ') event.stopPropagation()
      if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const last = row.childElementCount - 1
      let next = event.key === 'Home' ? 0 : event.key === 'End' ? last : i
      if (event.key === 'ArrowLeft') next--
      if (event.key === 'ArrowRight') next++
      // A fatbox and a paper sleeve can occupy very different widths.
      // Find the closest centre on the next visual row, without assuming a fixed grid.
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1
        const x = slot.offsetLeft + slot.offsetWidth / 2
        let distance = Infinity
        let top: number | undefined
        for (let j = i + step; j >= 0 && j <= last; j += step) {
          const candidate = row.children[j] as HTMLElement
          if (candidate.offsetTop === slot.offsetTop) continue
          top ??= candidate.offsetTop
          if (candidate.offsetTop !== top) break
          const d = Math.abs(candidate.offsetLeft + candidate.offsetWidth / 2 - x)
          if (d < distance) {
            distance = d
            next = j
          }
        }
      }
      row.children[next]?.querySelector<HTMLButtonElement>('[data-spine]')?.focus()
    }
    shelf.addEventListener('pointerover', inspect)
    shelf.addEventListener('pointerleave', hide)
    shelf.addEventListener('focusin', inspect)
    shelf.addEventListener('focusout', hide)
    shelf.addEventListener('keydown', browse)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      hide()
      shelf.removeEventListener('pointerover', inspect)
      shelf.removeEventListener('pointerleave', hide)
      shelf.removeEventListener('focusin', inspect)
      shelf.removeEventListener('focusout', hide)
      shelf.removeEventListener('keydown', browse)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [root, albums])
  if (!peek) return null
  const { album, left, top, thickness } = peek
  const src = sized(album.coverUrl, 180)
  return createPortal(
    <div className="cab-lens" aria-hidden="true" style={{ left, top }}>
      {src && <img key={src} src={src} alt="" />}
      <div>
        <strong>{album.name}</strong>
        <span>{album.artist}</span>
        {album.year ? album.year + ' · ' : ''}{thickness} mm
      </div>
    </div>, document.body,
  )
}

export function useCaseSize(root: Root, free: boolean, freeOpen: boolean) {
  const [size, resize] = useState({ height: 0, faceZoom: 1 })
  useLayoutEffect(() => {
    const stage = root.current?.parentElement
    if (!stage) return
    const controls = stage.querySelector<HTMLElement>('.cv-orbit-bar')
    const measure = () => {
      const room = stage.clientHeight - (controls ? controls.offsetHeight + 18 : 0)
      // In free orbit a diagonal can become vertical. Reserve room for it.
      const aspect = free ? (freeOpen ? 2.68 : 1.78) : 1.25
      const height = Math.max(60, Math.floor(Math.min(480, room / aspect, stage.clientWidth / 2.44)))
      const faceZoom = Math.max(1, Math.min(1.65, room / (height * 1.32)))
      resize(prev => prev.height === height && prev.faceZoom === faceZoom ? prev : { height, faceZoom })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    if (controls) observer.observe(controls)
    return () => observer.disconnect()
  }, [root, free, freeOpen])
  return size
}
