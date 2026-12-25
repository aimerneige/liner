import { useRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { Album, Packaging } from '../api/client'
import { presetPose } from './JewelCase'
import { useSpine } from './useSpine'

function Spine({ album }: { album: Album }) {
  return <div>{useSpine(album, useRef(null)).face}</div>
}
const shelf = (packaging: Partial<Packaging>) => {
  const album = {
    id: 'obi', name: 'Strip', artist: 'River', songCount: 1, duration: 240, starred: false, coverUrl: '/cover', sourceCoverUrl: '/cover',
    spineUrl: '/outer-left', rightSpineUrl: '/outer-right', packaging: { obiEnabled: true, ...packaging },
  } as Album
  return new DOMParser().parseFromString(renderToStaticMarkup(<Spine album={album} />), 'text/html')
}

it('stands a case with a reversed OBI on the shelf with the strip facing out', () => {
  for (const obiReversed of [undefined, true]) {
    const dom = shelf({ obiReversed })
    expect(dom.querySelectorAll('.spine-obi')).toHaveLength(1)
    // the outer scan is folded round from the rear
    expect(dom.querySelector('.spine-paper')?.getAttribute('src')).toBe(obiReversed ? '/outer-left' : '/outer-right')
  }
  expect(presetPose('spine', true).rotY).toBe(-presetPose('spine').rotY)
  // without the OBI the setting means nothing
  expect(shelf({ obiEnabled: false, obiReversed: true }).querySelector('.spine-paper')?.getAttribute('src')).toBe('/outer-right')
})

it('shows the open side of paper cases and outer cases under a reversed OBI', () => {
  expect(shelf({ obiReversed: true, caseType: 'digipak' }).querySelector('.jc-digipak-sandwich')).toBeTruthy()
  expect(shelf({ obiReversed: true, caseType: 'sleeve' }).querySelector('.jc-sleeve-mouth')).toBeTruthy()
  const slip = shelf({ obiReversed: true, slipcaseEnabled: true })
  expect(slip.querySelector('.spine-slip-edge')).toBeTruthy()
  expect(slip.querySelectorAll('.spine-obi')).toHaveLength(1)
  expect(shelf({ slipcaseEnabled: true }).querySelector('.spine-slip-edge, .spine-mouth')).toBeNull()
})
