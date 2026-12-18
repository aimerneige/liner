import { useEffect, useState } from 'react'
import { readCoverPalette } from '../packaging/coverPalette'

/** The main colours of a cover: undefined until it is read, null when there is none (''). */
export function useCoverSwatches(url: string | undefined): string[] | null | undefined {
  const [read, setRead] = useState<{ url: string; swatches: string[] | null }>()
  useEffect(() => {
    if (!url) return
    let live = true
    const done = (swatches: string[] | null) => live && setRead({ url, swatches })
    readCoverPalette(url).then((palette) => done(palette.swatches), () => done(null))
    return () => {
      live = false
    }
  }, [url])
  if (url === '') return null
  return url && read?.url === url ? read.swatches : undefined
}
