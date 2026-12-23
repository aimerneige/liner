import { useCallback, useState } from 'react'
import type { SheetCut } from '../packaging/sheets'
import { ArtworkCropper, type CropRequest, type SquareCrop } from './ArtworkCropper'
import { SheetCutter, type CutRequest } from './SheetCutter'

/** Ask for a crop of a fixed shape, usually square; resolves to the crop, or null when cancelled. */
export function useCropper() {
  const [req, setReq] = useState<(CropRequest & { resolve: (r: SquareCrop | null) => void }) | null>(null)
  const crop = useCallback((r: CropRequest) => new Promise<SquareCrop | null>((resolve) => setReq({ ...r, resolve })), [])
  const el = req && (
    <ArtworkCropper
      {...req}
      onComplete={(res) => {
        req.resolve(res)
        setReq(null)
      }}
    />
  )
  return [crop, el] as const
}

/** Ask how to cut a scanned sheet into its panels; resolves null when cancelled. */
export function useSheetCutter() {
  const [req, setReq] = useState<(CutRequest & { resolve: (r: SheetCut | null) => void }) | null>(null)
  const cut = useCallback((r: CutRequest) => new Promise<SheetCut | null>((resolve) => setReq({ ...r, resolve })), [])
  const el = req && (
    <SheetCutter
      key={`${req.name}-${req.current ?? 0}`}
      {...req}
      onComplete={(res) => {
        req.resolve(res)
        setReq(null)
      }}
    />
  )
  return [cut, el] as const
}

export const dataBlob = async (url: string) => (await fetch(url)).blob()
