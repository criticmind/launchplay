/**
 * Procedural placeholder art, so mocks look like a real library without shipping
 * copyrighted images. Real builds load poster/hero/screenshots from manifest URLs
 * (cached under games/<id>/media/).
 */

export type Motif = 'mountains' | 'sun' | 'grid' | 'waves' | 'orbs' | 'forest' | 'city' | 'rings'

export interface ArtStyle {
  hue: number
  hue2: number
  motif: Motif
}

type Kind = 'poster' | 'hero' | 'shot'

const SIZE: Record<Kind, [number, number]> = {
  poster: [600, 900],
  hero: [1920, 1080],
  shot: [1280, 720]
}

function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) % 10000) / 10000
  }
}

function esc(t: string) {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function motifLayer(style: ArtStyle, w: number, h: number, r: () => number): string {
  const { hue, hue2 } = style
  const c = (hh: number, s: number, l: number, a = 1) => `hsla(${hh},${s}%,${l}%,${a})`
  switch (style.motif) {
    case 'mountains': {
      let out = ''
      for (let layer = 0; layer < 4; layer++) {
        const base = h * (0.45 + layer * 0.13)
        let d = `M0 ${h} L0 ${base}`
        const steps = 7 + layer * 2
        for (let i = 1; i <= steps; i++) {
          d += ` L${(w / steps) * i} ${base - r() * h * (0.25 - layer * 0.04)}`
        }
        d += ` L${w} ${h} Z`
        out += `<path d="${d}" fill="${c(hue2, 40, 12 + layer * 6, 0.92)}"/>`
      }
      return `<circle cx="${w * 0.7}" cy="${h * 0.28}" r="${w * 0.09}" fill="${c(hue, 90, 80, 0.9)}"/>` + out
    }
    case 'sun': {
      let out = `<circle cx="${w / 2}" cy="${h * 0.55}" r="${w * 0.3}" fill="url(#sun)"/>`
      for (let i = 0; i < 9; i++) {
        const y = h * 0.55 + i * h * 0.025
        out += `<rect x="0" y="${y}" width="${w}" height="${h * 0.008 + i * 1.2}" fill="${c(hue2, 60, 10)}"/>`
      }
      out += `<rect x="0" y="${h * 0.72}" width="${w}" height="${h * 0.28}" fill="${c(hue2, 60, 8)}"/>`
      for (let i = -10; i <= 10; i++) {
        out += `<line x1="${w / 2}" y1="${h * 0.72}" x2="${w / 2 + i * w * 0.15}" y2="${h}" stroke="${c(hue, 90, 60, 0.5)}" stroke-width="2"/>`
      }
      for (let i = 0; i < 6; i++) {
        const y = h * 0.72 + Math.pow(i / 6, 2) * h * 0.28
        out += `<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="${c(hue, 90, 60, 0.4)}" stroke-width="2"/>`
      }
      return out
    }
    case 'grid': {
      let out = ''
      const n = 9
      const cell = Math.max(w, h) / n
      for (let x = 0; x < n; x++)
        for (let y = 0; y < n * 1.6; y++) {
          if (r() > 0.55) {
            out += `<rect x="${x * cell + 4}" y="${y * cell + 4}" width="${cell - 8}" height="${cell - 8}" rx="${cell * 0.18}" fill="${c(r() > 0.5 ? hue : hue2, 70, 35 + r() * 30, 0.35 + r() * 0.5)}"/>`
          }
        }
      return out
    }
    case 'waves': {
      let out = ''
      for (let i = 0; i < 7; i++) {
        const y = h * (0.35 + i * 0.1)
        const a = h * 0.04
        out += `<path d="M0 ${y} Q ${w * 0.25} ${y - a} ${w * 0.5} ${y} T ${w} ${y} L ${w} ${h} L 0 ${h} Z" fill="${c(hue2 + i * 4, 60, 20 + i * 5, 0.55)}"/>`
      }
      return `<circle cx="${w * 0.3}" cy="${h * 0.22}" r="${w * 0.12}" fill="${c(hue, 30, 92, 0.85)}"/>` + out
    }
    case 'orbs': {
      let out = ''
      for (let i = 0; i < 14; i++) {
        out += `<circle cx="${r() * w}" cy="${r() * h}" r="${(0.04 + r() * 0.18) * w}" fill="${c(r() > 0.5 ? hue : hue2, 80, 55 + r() * 20, 0.25 + r() * 0.35)}"/>`
      }
      return out
    }
    case 'forest': {
      let out = ''
      for (let layer = 0; layer < 3; layer++) {
        const count = 9 + layer * 5
        for (let i = 0; i < count; i++) {
          const x = r() * w
          const th = h * (0.25 + r() * 0.25) * (1 - layer * 0.15)
          const base = h * (0.75 + layer * 0.1)
          const tw = th * 0.35
          out += `<path d="M${x} ${base - th} L${x + tw / 2} ${base} L${x - tw / 2} ${base} Z" fill="${c(hue2, 35, 10 + layer * 7, 0.95)}"/>`
        }
        out += `<rect x="0" y="${h * (0.75 + layer * 0.1)}" width="${w}" height="${h}" fill="${c(hue2, 35, 8 + layer * 5)}"/>`
      }
      return `<circle cx="${w * 0.5}" cy="${h * 0.3}" r="${w * 0.16}" fill="${c(hue, 70, 85, 0.6)}"/>` + out
    }
    case 'city': {
      let out = ''
      for (let layer = 0; layer < 3; layer++) {
        let x = 0
        while (x < w) {
          const bw = w * (0.05 + r() * 0.08)
          const bh = h * (0.15 + r() * 0.35) * (1 - layer * 0.2)
          const y = h - bh - layer * h * 0.02
          out += `<rect x="${x}" y="${y}" width="${bw - 3}" height="${bh}" fill="${c(hue2, 40, 8 + layer * 6)}"/>`
          for (let wy = y + 10; wy < h - 10; wy += 22)
            for (let wx = x + 6; wx < x + bw - 12; wx += 16)
              if (r() > 0.7) out += `<rect x="${wx}" y="${wy}" width="6" height="9" fill="${c(hue, 95, 65, 0.85)}"/>`
          x += bw
        }
      }
      return out
    }
    case 'rings': {
      let out = ''
      for (let i = 12; i > 0; i--) {
        out += `<circle cx="${w * 0.5}" cy="${h * 0.45}" r="${(i / 12) * Math.max(w, h) * 0.55}" fill="none" stroke="${c(i % 2 ? hue : hue2, 75, 60, 0.12 + (12 - i) * 0.03)}" stroke-width="${6 + i * 2}"/>`
      }
      return out + `<circle cx="${w * 0.5}" cy="${h * 0.45}" r="${w * 0.08}" fill="${c(hue, 90, 75)}"/>`
    }
  }
}

export function makeArt(style: ArtStyle, kind: Kind, seed: number, title?: string): string {
  const [w, h] = SIZE[kind]
  const r = rng(seed * 7919 + kind.length * 31)
  const { hue, hue2 } = style
  const titleSvg =
    kind === 'poster' && title
      ? `<rect x="0" y="${h * 0.62}" width="${w}" height="${h * 0.38}" fill="url(#fade)"/>
         <text x="${w / 2}" y="${h * 0.86}" text-anchor="middle" font-family="-apple-system, 'SF Pro Display', 'Segoe UI', Inter, sans-serif" font-weight="800" font-size="${Math.min(66, Math.floor(740 / title.length))}" fill="#fff" letter-spacing="1">${esc(title.toUpperCase())}</text>`
      : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0.4" y2="1">
<stop offset="0" stop-color="hsl(${hue},70%,${kind === 'shot' ? 45 : 55}%)"/>
<stop offset="1" stop-color="hsl(${hue2},65%,14%)"/>
</linearGradient>
<radialGradient id="sun"><stop offset="0" stop-color="hsl(${hue},100%,75%)"/><stop offset="1" stop-color="hsl(${hue + 30},90%,55%)"/></radialGradient>
<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.75"/></linearGradient>
</defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/>
${motifLayer(style, w, h, r)}
${titleSvg}
</svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

/** Deterministic style for a game that has no art of its own (e.g. imported from disk). */
export function styleForTitle(title: string): { style: ArtStyle; seed: number } {
  let h = 0
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const motifs: Motif[] = ['mountains', 'sun', 'grid', 'waves', 'orbs', 'forest', 'city', 'rings']
  return { style: { hue: h % 360, hue2: (h >> 8) % 360, motif: motifs[h % motifs.length] }, seed: h }
}
