import { useMemo, useState } from 'react'
import { makeArt, styleForTitle } from '../../../shared/mock/art'

/** Generated cover with the title, for games whose poster is missing or does not load. */
export function generatedCover(title: string, kind: 'poster' | 'hero' = 'poster'): string {
  const { style, seed } = styleForTitle(title)
  return makeArt(style, kind, seed, title)
}

/** A poster image that falls back to a generated cover when there is none or it fails to load. */
export function Cover({ src, title, kind = 'poster' }: { src?: string; title: string; kind?: 'poster' | 'hero' }) {
  const [failed, setFailed] = useState<string | null>(null)
  const fallback = useMemo(() => generatedCover(title, kind), [title, kind])
  const url = src && failed !== src ? src : fallback
  return <img src={url} alt="" loading="lazy" draggable={false} onError={() => src && setFailed(src)} />
}
