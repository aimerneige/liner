import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AlbumDetail, Asset } from '../api/client'
import { sameShape } from '../lib/originals'
import { CaseAIMark } from './AIMark'

const part = (kind: Asset['kind'], ai = true, discNo?: number) => ({ id: 1, kind, discNo, url: '', width: 1, height: 1, ai }) as Asset
const mark = (assets: Asset[], packaging: AlbumDetail['packaging'] = {}) =>
  renderToStaticMarkup(<CaseAIMark album={{ assets, packaging, discs: [{ no: 1 }, { no: 2 }], extras: [] } as unknown as AlbumDetail} />)
const text = (html: string) => html.replace(/<[^>]*>/g, '')

describe('the mark of pictures an image model made', () => {
  it('names the parts that are no scans', () => {
    expect(mark([part('back', false), part('spine', false)])).toBe('')
    expect(text(mark([part('back'), part('spine', false), part('disc', true, 2)]))).toBe('AI-restored: Back, Disc 2')
  })

  it('leaves out what is not on the case', () => {
    expect(mark([part('obi'), part('slipcase_top')])).toBe('')
    expect(text(mark([part('obi')], { obiEnabled: true }))).toContain('OBI')
  })

  it('names three, and all of them in the tooltip', () => {
    const html = mark([part('back'), part('spine'), part('spine_right'), part('booklet_back')])
    expect(text(html)).toBe('AI-restored: Back, Left spine, Right spine…')
    expect(html).toContain('Right spine, ')
  })
})

it('a cut fits another picture of the same shape', () => {
  const scan = { width: 4961, height: 3508 }
  expect(sameShape(scan, { width: 4096, height: 2896 })).toBe(true)
  expect(sameShape(scan, { width: 4096, height: 3072 })).toBe(false)
  expect(sameShape(scan, { width: 3508, height: 4961 })).toBe(false)
})
