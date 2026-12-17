// Builds the README badges for games and catalogs (docs/badges.md).
//
//   node scripts/badges.mjs        (or: npm run badges)
//
// Writes docs/badges/*.svg (the Pages workflow copies them into the site). Each badge comes in
// two styles: a small one in the shape of shields.io badges (20 px) and a large button (32 px).
// Text widths are estimated from Verdana metrics; textLength keeps the text inside its box
// whichever font the viewer has.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

// Brand gradient, same as the app icon (scripts/icons.mjs).
const COLORS = ['#ff6a3d', '#ff2d7a', '#7a5cff']
const FONT = 'Verdana,Geneva,DejaVu Sans,sans-serif'

// Advance widths of Verdana at 11 px (regular) and 10 px bold, close enough for layout.
const REGULAR = {
  ' ': 3.9, a: 6.6, b: 6.8, c: 5.7, d: 6.8, e: 6.6, f: 3.8, g: 6.8, h: 7, i: 3, j: 3.8, k: 6.5, l: 3, m: 10.7, n: 7, o: 6.7,
  p: 6.8, q: 6.8, r: 4.7, s: 5.7, t: 4.3, u: 7, v: 6.5, w: 9, x: 6.5, y: 6.5, z: 5.8, L: 6.1, P: 6.6, I: 4.6, G: 8.4
}
const BOLD = {
  ' ': 3.5, A: 7.8, C: 7.3, E: 6.8, G: 8.1, H: 8.4, I: 5.1, L: 6.4, N: 8.4, O: 8.5, P: 7.3, T: 6.8, U: 8.1, Y: 7.5
}
const width = (text, table, fallback) => [...text].reduce((w, c) => w + (table[c] ?? fallback), 0)

const gradient = (id) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${COLORS[0]}"/>
    <stop offset=".5" stop-color="${COLORS[1]}"/>
    <stop offset="1" stop-color="${COLORS[2]}"/>
  </linearGradient>`

/** The app icon's glyph (play triangle with motion lines) in a box of `size` at x, y. */
function glyph(x, y, size, color) {
  const s = size / 100
  const p = (px, py) => `${(x + px * s).toFixed(2)},${(y + py * s).toFixed(2)}`
  return `<g fill="${color}" stroke="${color}" stroke-linejoin="round" stroke-linecap="round">
    <polygon points="${p(42, 24)} ${p(42, 76)} ${p(86, 50)}" stroke-width="${(12 * s).toFixed(2)}"/>
    <line x1="${(x + 8 * s).toFixed(2)}" y1="${(y + 50 * s).toFixed(2)}" x2="${(x + 24 * s).toFixed(2)}" y2="${(y + 50 * s).toFixed(2)}" stroke-width="${(9 * s).toFixed(2)}"/>
    <line x1="${(x + 16 * s).toFixed(2)}" y1="${(y + 32 * s).toFixed(2)}" x2="${(x + 27 * s).toFixed(2)}" y2="${(y + 32 * s).toFixed(2)}" stroke-width="${(9 * s).toFixed(2)}" opacity=".75"/>
    <line x1="${(x + 16 * s).toFixed(2)}" y1="${(y + 68 * s).toFixed(2)}" x2="${(x + 27 * s).toFixed(2)}" y2="${(y + 68 * s).toFixed(2)}" stroke-width="${(9 * s).toFixed(2)}" opacity=".75"/>
  </g>`
}

/** Shields-style badge: [icon label | message], 20 px high. */
function small({ label, message, title }) {
  const icon = 14
  const labelW = Math.round(width(label, REGULAR, 7) + icon + 5 + 4 + 6)
  const msgW = Math.round(width(message, REGULAR, 7) + 12)
  const w = labelW + msgW
  const lx = (icon + 5 + 4 + (labelW - 6)) / 2 + 1
  const mx = labelW + msgW / 2
  const text = (x, value, len) =>
    `<text x="${x * 10}" y="150" fill="#010101" fill-opacity=".3" transform="scale(.1)" textLength="${len * 10}">${value}</text>
    <text x="${x * 10}" y="140" transform="scale(.1)" textLength="${len * 10}">${value}</text>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${title}">
  <title>${title}</title>
  <defs>
  ${gradient('brand')}
  <linearGradient id="shine" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="round"><rect width="${w}" height="20" rx="3" fill="#fff"/></clipPath>
  </defs>
  <g clip-path="url(#round)">
    <rect width="${labelW}" height="20" fill="#2f2f36"/>
    <rect x="${labelW}" width="${msgW}" height="20" fill="url(#brand)"/>
    <rect width="${w}" height="20" fill="url(#shine)"/>
  </g>
  <rect x="5" y="3" width="${icon}" height="${icon}" rx="3.5" fill="url(#brand)"/>
  ${glyph(5, 3, icon, '#fff')}
  <g fill="#fff" text-anchor="middle" font-family="${FONT}" text-rendering="geometricPrecision" font-size="110">
    ${text(lx, label, Math.round(width(label, REGULAR, 7)))}
    ${text(mx, message, Math.round(width(message, REGULAR, 7)))}
  </g>
</svg>
`
}

/** Large button: [icon TEXT] on the brand gradient, 32 px high. */
function large({ text, title }) {
  const icon = 18
  const spacing = 1
  const textW = Math.round(width(text, BOLD, 7.6) + spacing * (text.length - 1))
  const w = 12 + icon + 8 + textW + 14
  const tx = 12 + icon + 8
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="32" role="img" aria-label="${title}">
  <title>${title}</title>
  <defs>
  ${gradient('brand')}
  <linearGradient id="shine" x2="0" y2="100%">
    <stop offset="0" stop-color="#fff" stop-opacity=".16"/>
    <stop offset="1" stop-opacity=".12"/>
  </linearGradient>
  </defs>
  <rect width="${w}" height="32" rx="6" fill="url(#brand)"/>
  <rect width="${w}" height="32" rx="6" fill="url(#shine)"/>
  ${glyph(12, 7, icon, '#fff')}
  <g fill="#fff" font-family="${FONT}" font-weight="bold" font-size="11" letter-spacing="${spacing}" text-rendering="geometricPrecision">
    <text x="${tx}" y="21" fill="#000" fill-opacity=".25" textLength="${textW}">${text}</text>
    <text x="${tx}" y="20" textLength="${textW}">${text}</text>
  </g>
</svg>
`
}

const BADGES = {
  'play.svg': small({ label: 'LaunchPlay', message: 'Play', title: 'Play on LaunchPlay' }),
  'play-large.svg': large({ text: 'PLAY ON LAUNCHPLAY', title: 'Play on LaunchPlay' }),
  'install.svg': small({ label: 'LaunchPlay', message: 'Install', title: 'Install LaunchPlay' }),
  'install-large.svg': large({ text: 'GET LAUNCHPLAY', title: 'Install LaunchPlay' })
}

mkdirSync(join(root, 'docs/badges'), { recursive: true })
for (const [name, svg] of Object.entries(BADGES)) writeFileSync(join(root, 'docs/badges', name), svg)
process.stdout.write(`Wrote ${Object.keys(BADGES).join(', ')} to docs/badges\n`)
