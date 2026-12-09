import { useCallback, useState } from 'react'
import type { ArtworkCropResult } from '../packaging/cropArtwork'
import { ArtworkCropper, type CropRequest } from './ArtworkCropper'

/** Ask for a crop; resolves null when cancelled. */
export function useCropper() {
  const [req, setReq] = useState<(CropRequest & { resolve: (r: ArtworkCropResult | null) => void }) | null>(null)
  const crop = useCallback((r: CropRequest) => new Promise<ArtworkCropResult | null>((resolve) => setReq({ ...r, resolve })), [])
  const el = req && (
    <ArtworkCropper
      key={`${req.name}-${req.current ?? 0}`}
      {...req}
      onComplete={(res) => {
        req.resolve(res)
        setReq(null)
      }}
    />
  )
  return [crop, el] as const
}

export const dataBlob = async (url: string) => (await fetch(url)).blob()
