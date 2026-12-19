import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { caseArt } from '../packaging/caseArt'
import { packAlbum } from '../packaging/liner'
import { JewelCase } from './JewelCase'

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
  expect(dom.querySelector('.jc-cover, .jc-lid-in-paper, .jc-insert, .jc-tray-insert, .jc-spine-paper, .jc-spine-inside, .jc-obi, .jc-booklet-edge')).toBeNull()
  const label = dom.querySelector('[data-print="cd-r"]')
  expect(label?.textContent).toContain("CD-R")
  expect(label?.textContent).not.toContain(art.title)
  expect(label?.textContent).not.toContain(art.artist)
  expect(html).not.toContain('Open booklet')
})
