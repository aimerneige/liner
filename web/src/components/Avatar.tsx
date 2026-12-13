import { useState } from 'react'

/** A user's picture, or the first letter of the name. */
export function Avatar({ name, url, size = 30 }: { name: string; url?: string; size?: number }) {
  const [broken, setBroken] = useState<string>()
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.43 }} aria-hidden="true">
      {url && url !== broken ? <img src={url} alt="" onError={() => setBroken(url)} /> : [...name][0]}
    </span>
  )
}
