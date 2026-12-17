// Builds the app icon for every OS from one vector design.
//
//   node scripts/icons.mjs        (or: make icons / npm run icons)
//
// Writes into build/ (electron-builder's buildResources):
//   icon.svg            the design at full size, for reference and editing
//   icon.icns           macOS: rounded "squircle" on the 824/1024 grid with a drop shadow
//   icon.ico            Windows: 16-256 px, small sizes use a simplified glyph
//   icon.png            1024 px fallback (electron-builder, Linux)
//   icons/NxN.png       Linux hicolor sizes for AppImage / .desktop
// and src/main/assets/icon.png (window and dock icon at runtime),
// src/renderer/public/favicon.png (browser tab of `npm run web`).
//
// Only @resvg/resvg-js is needed; ICO and ICNS containers are written here (PNG entries).
import { Resvg } from '@resvg/resvg-js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = (p) => {
  const file = join(root, p)
  mkdirSync(dirname(file), { recursive: true })
  return file
}

// Brand gradient, same as .brand-mark in the sidebar.
const COLORS = ['#ff6a3d', '#ff2d7a', '#7a5cff']

/**
 * The design on a 1024 canvas.
 * inset: empty margin around the tile; radius: tile corner radius (in tile units of 1024);
 * shadow: macOS-style drop shadow; small: simplified glyph for 16-32 px.
 */
function svg({ inset = 0, radius = 230, shadow = false, small = false } = {}) {
  const size = 1024 - inset * 2
  const scale = size / 1024
  // Rounded play triangle: a polygon stroked with round joins in its own colour.
  const tri = small
    ? { pts: '370,262 370,762 790,512', stroke: 110 }
    : { pts: '448,320 448,704 770,512', stroke: 96 }
  // Motion lines on the left: the "launch" in LaunchPlay. Left out at small sizes.
  const lines = small
    ? ''
    : `<g stroke="#fff" stroke-linecap="round" stroke-width="54">
        <line x1="236" y1="512" x2="340" y2="512"/>
        <line x1="290" y1="398" x2="356" y2="398" opacity=".72"/>
        <line x1="290" y1="626" x2="356" y2="626" opacity=".72"/>
      </g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${COLORS[0]}"/>
      <stop offset=".5" stop-color="${COLORS[1]}"/>
      <stop offset="1" stop-color="${COLORS[2]}"/>
    </linearGradient>
    <radialGradient id="glow" cx=".3" cy=".18" r=".85">
      <stop offset="0" stop-color="#fff" stop-opacity=".28"/>
      <stop offset=".6" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <filter id="drop" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="12" stdDeviation="14" flood-color="#000" flood-opacity=".32"/>
    </filter>
    <filter id="glyph" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="10" stdDeviation="16" flood-color="#5a0a3a" flood-opacity=".35"/>
    </filter>
  </defs>
  <g transform="translate(${inset} ${inset}) scale(${scale})">
    <g${shadow ? ' filter="url(#drop)"' : ''}>
      <rect width="1024" height="1024" rx="${radius}" fill="url(#bg)"/>
      <rect width="1024" height="1024" rx="${radius}" fill="url(#glow)"/>
      ${small ? '' : `<rect x="3" y="3" width="1018" height="1018" rx="${radius - 3}" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="6"/>`}
    </g>
    <g${small ? '' : ' filter="url(#glyph)"'}>
      ${lines}
      <polygon points="${tri.pts}" fill="#fff" stroke="#fff" stroke-width="${tri.stroke}" stroke-linejoin="round"/>
    </g>
  </g>
</svg>
`
}

const render = (source, px) => new Resvg(source, { fitTo: { mode: 'width', value: px } }).render().asPng()

// Per-OS variants. macOS follows Apple's grid: 824 px tile on a 1024 canvas, with shadow.
const mac = svg({ inset: 100, radius: 230, shadow: true })
// Windows and Linux: tile nearly fills the canvas, no shadow (it muddies small sizes).
const tile = svg({ inset: 32, radius: 220 })
const tileSmall = svg({ inset: 0, radius: 200, small: true })
const pick = (px) => (px <= 32 ? tileSmall : tile)

/** ICO with PNG-compressed entries (supported since Windows Vista). */
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let offset = head.length
  images.forEach(({ px, png }, i) => {
    const e = 6 + i * 16
    head.writeUInt8(px >= 256 ? 0 : px, e)
    head.writeUInt8(px >= 256 ? 0 : px, e + 1)
    head.writeUInt16LE(1, e + 4) // colour planes
    head.writeUInt16LE(32, e + 6) // bits per pixel
    head.writeUInt32LE(png.length, e + 8)
    head.writeUInt32LE(offset, e + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...images.map((i) => i.png)])
}

/** ICNS with PNG entries; each OSType names a pixel size (and @2x slot). */
function icns(entries) {
  const chunks = entries.map(({ type, png }) => {
    const h = Buffer.alloc(8)
    h.write(type, 0, 'ascii')
    h.writeUInt32BE(png.length + 8, 4)
    return Buffer.concat([h, png])
  })
  const body = Buffer.concat(chunks)
  const h = Buffer.alloc(8)
  h.write('icns', 0, 'ascii')
  h.writeUInt32BE(body.length + 8, 4)
  return Buffer.concat([h, body])
}

const cache = new Map()
const png = (source, px) => {
  const key = `${source === mac ? 'mac' : source === tile ? 'tile' : 'small'}:${px}`
  if (!cache.has(key)) cache.set(key, render(source, px))
  return cache.get(key)
}

// macOS
const ICNS_TYPES = [
  ['icp4', 16], ['icp5', 32], ['ic11', 32], ['icp6', 64], ['ic12', 64],
  ['ic07', 128], ['ic08', 256], ['ic13', 256], ['ic09', 512], ['ic14', 512], ['ic10', 1024]
]
writeFileSync(out('build/icon.icns'), icns(ICNS_TYPES.map(([type, px]) => ({ type, png: png(mac, px) }))))

// Windows
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]
writeFileSync(out('build/icon.ico'), ico(ICO_SIZES.map((px) => ({ px, png: png(pick(px), px) }))))

// Linux
for (const px of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
  writeFileSync(out(`build/icons/${px}x${px}.png`), png(pick(px), px))
}
writeFileSync(out('build/icon.png'), png(tile, 1024))
writeFileSync(out('build/icon.svg'), tile)

// Runtime: window/taskbar icon on Windows and Linux, dock icon in macOS dev runs.
writeFileSync(out('src/main/assets/icon.png'), png(tile, 512))
writeFileSync(out('src/main/assets/icon-mac.png'), png(mac, 512))
writeFileSync(out('src/renderer/public/favicon.png'), png(tileSmall, 64))

// Previews for review, not used by the build.
if (process.argv.includes('--preview')) {
  writeFileSync(out('build/.preview/mac-1024.png'), png(mac, 1024))
  writeFileSync(out('build/.preview/tile-1024.png'), png(tile, 1024))
  for (const px of [16, 32, 48]) writeFileSync(out(`build/.preview/small-${px}.png`), png(pick(px), px))
}
process.stdout.write('Icons written to build/, src/main/assets/ and src/renderer/public/\n')
