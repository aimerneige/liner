import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { caseArt } from '../packaging/caseArt'
import { packAlbum } from '../packaging/liner'
import { DEFAULT_ORBIT, JewelCase, MAX_ZOOM, zoomTo } from './JewelCase'

it.each(['jewel', 'slim', 'fatbox'] as const)('folds the outer scan around a %s from the rear, keeping the inside in front view', (caseType) => {
  const album = packAlbum({
    id: 'folds', name: 'Folds', artist: 'River', songCount: 1, duration: 240,
    starred: false, coverUrl: '/cover', sourceCoverUrl: '/cover', packaging: { caseType, slipcaseEnabled: true },
    spineUrl: '/outer-left', rightSpineUrl: '/outer-right',
  })
  const art = caseArt({ ...album, spineInsideUrl: '/inner-left', rightSpineInsideUrl: '/inner-right' })
  const render = (blankPanels: string[]) => {
    const html = renderToStaticMarkup(
      <JewelCase height={400} view="back" art={{ ...art, blankPanels }} title={art.title} playing={false} />,
    )
    return new DOMParser().parseFromString(html, 'text/html')
  }
  const dom = render([])
  const src = (selector: string) => dom.querySelector(selector)?.getAttribute('src')
  expect(src('.jc-left .jc-spine-paper')).toBe('/outer-right')
  expect(src('.jc-right .jc-spine-paper')).toBe('/outer-left')
  expect(src('.jc-slip-paper')).toBe('/outer-right')
  expect(src('.jc-spine-inside.left img')).toBe('/inner-left')
  expect(src('.jc-spine-inside.right img')).toBe('/inner-right')
  const blank = render(['spine_right'])
  expect(blank.querySelector('.jc-left .jc-spine-paper, .jc-slip-paper')).toBeNull()
  expect(blank.querySelector('.jc-right .jc-spine-paper')?.getAttribute('src')).toBe('/outer-left')
})

it.each(['front', 'open'] as const)('keeps the plastic and disc but no printed parts in the %s view', (view) => {
  const art = caseArt(packAlbum({
    id: 'a', name: '蓝色时刻 <Live>', artist: 'River & Sky', year: 2025, genre: '', songCount: 1,
    duration: 240, starred: false, coverUrl: '/cover', sourceCoverUrl: '/cover',
    packaging: { blankCase: true, obiEnabled: true, slipcaseEnabled: true },
  }))
  const html = renderToStaticMarkup(
    <JewelCase height={400} view={view} art={art} title={art.title} playing={false} inside={<button>Open booklet</button>} />,
  )
  const dom = new DOMParser().parseFromString(html, 'text/html')
  expect(dom.querySelector('.jc-lid-front')).toBeTruthy()
  expect(dom.querySelector('.jc-tray-frame')).toBeTruthy()
  expect(dom.querySelectorAll('[data-mesh="frontLid"] [data-mesh="bookletStop"]')).toHaveLength(2)
  expect(dom.querySelector('.jc-cover, .jc-lid-in-paper, .jc-insert, .jc-tray-insert, .jc-spine-paper, .jc-spine-inside, .jc-obi, .jc-booklet-edge')).toBeNull()
  const label = dom.querySelector('[data-print="cd-r"]')
  expect(label?.textContent).toContain("CD-R")
  expect(label?.textContent).not.toContain(art.title)
  expect(label?.textContent).not.toContain(art.artist)
  expect(html).not.toContain('Open booklet')
})

it.each(['digipak', 'sleeve'] as const)('keeps a %s centred without moulded booklet stops', (caseType) => {
  const art = caseArt(packAlbum({
    id: 'paper', name: 'Paper', artist: 'River', songCount: 1, duration: 240,
    starred: false, coverUrl: '/cover', sourceCoverUrl: '/cover', packaging: { caseType }, spineUrl: '/jacket',
  }))
  expect(art.bookletSeat).toBe(0)
  const html = renderToStaticMarkup(<JewelCase height={400} view="open" art={art} title={art.title} playing={false} />)
  expect(html).not.toContain('bookletStop')
  const dom = new DOMParser().parseFromString(html, 'text/html')
  expect(dom.querySelector('.jc-left .jc-spine-paper')?.getAttribute('src')).toBe('/jacket')
  expect(dom.querySelector('.jc-right .jc-spine-paper')).toBeNull()
})

it('shows the data side through an empty clear tray only while the disc is seated', () => {
  const art = caseArt(packAlbum({
    id: 'clear', name: 'Glass', artist: 'River', songCount: 1, duration: 240,
    starred: false, coverUrl: '/cover', sourceCoverUrl: '/cover',
    packaging: { blankPanels: ['back', 'back_inside'], trayType: 'clear', discFormats: { 1: 'dvd' } },
  }))
  function rear(patch: Partial<typeof art> = {}, hiddenDisc?: number) {
    const html = renderToStaticMarkup(
      <JewelCase height={400} view="back" art={{ ...art, ...patch }} title={art.title} playing={false} hiddenDisc={hiddenDisc} />,
    )
    return new DOMParser().parseFromString(html, 'text/html')
  }
  const dom = rear()
  expect(dom.querySelector('[data-clear-back] .jc-tray .cd-read-side')?.getAttribute('data-format')).toBe('dvd')
  expect(dom.querySelector('.jc-rear-creases, [data-clear-lid]')).toBeNull()
  expect(rear({}, 0).querySelector('.cd-read-side')).toBeNull()
  for (const patch of [{ trayType: 'solid' as const }, { backInlay: '/outer' }, { innerInlay: '/inner' }, { hasPlasticShell: false }]) {
    expect(rear(patch).querySelector('[data-clear-back], .cd-read-side')).toBeNull()
  }
})

it.each([false, true])('wraps the OBI around one edge, also of an outer case (reversed: %s)', (obiReversed) => {
  for (const slipcaseEnabled of [false, true]) {
    const art = caseArt(packAlbum({
      id: 'obi', name: 'Strip', artist: 'River', songCount: 1, duration: 240,
      starred: false, coverUrl: '/cover', sourceCoverUrl: '/cover', packaging: { obiEnabled: true, obiReversed, slipcaseEnabled },
    }))
    const html = renderToStaticMarkup(<JewelCase height={400} view="front" art={art} title={art.title} playing={false} />)
    const dom = new DOMParser().parseFromString(html, 'text/html')
    const part = (face: string) => dom.querySelector(`.jc-obi-${face}`)?.getAttribute('data-part')
    expect(dom.querySelectorAll('.jc-obi')).toHaveLength(3)
    expect([part('front'), part('back')]).toEqual(obiReversed ? ['back', 'front'] : ['front', 'back'])
    const edge = slipcaseEnabled ? (obiReversed ? '.mouth' : '.spine') : obiReversed ? '.jc-right' : '.jc-left'
    expect(dom.querySelector(`${edge} > .jc-obi-spine`)).toBeTruthy()
  }
})

it('zooms towards a point, which stays where it is', () => {
  const near = zoomTo(DEFAULT_ORBIT, 3, 100, -40)
  expect(near).toMatchObject({ zoom: 3, x: -200, y: 80 })
  // on from the middle, and all the way back from the same point
  expect(zoomTo(near, 1.5)).toMatchObject({ zoom: 1.5, x: -100, y: 40 })
  expect(zoomTo(near, 1, 100, -40)).toMatchObject({ zoom: 1, x: 0, y: 0 })
  expect(zoomTo(near, 100).zoom).toBe(MAX_ZOOM)
})
