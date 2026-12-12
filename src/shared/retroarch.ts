import type { RomPlatform } from './roms'

/*
 * What the built-in RetroArch plugin knows about libretro cores and the consoles' gamepads.
 * Shared, because the plugin's settings schema (builtin-plugins.ts) is built from it.
 */

export interface CoreInfo {
  /** File name without "_libretro.<ext>". */
  id: string
  /** Display name, and the library name RetroArch uses for its remap folders. */
  name: string
}

/** Cores per system, best first: the first one installed is used when the core is "auto". */
export const CORES: Record<RomPlatform, CoreInfo[]> = {
  snes: [
    { id: 'snes9x', name: 'Snes9x' },
    { id: 'bsnes', name: 'bsnes' },
    { id: 'snes9x2010', name: 'Snes9x 2010' },
    { id: 'mesen-s', name: 'Mesen-S' },
    { id: 'bsnes_hd_beta', name: 'bsnes-hd beta' }
  ],
  'sega-genesis': [
    { id: 'genesis_plus_gx', name: 'Genesis Plus GX' },
    { id: 'picodrive', name: 'PicoDrive' },
    { id: 'blastem', name: 'BlastEm' },
    { id: 'genesis_plus_gx_wide', name: 'Genesis Plus GX Wide' }
  ],
  'sega-master-system': [
    { id: 'genesis_plus_gx', name: 'Genesis Plus GX' },
    { id: 'picodrive', name: 'PicoDrive' },
    { id: 'gearsystem', name: 'Gearsystem' },
    { id: 'smsplus', name: 'SMS Plus GX' }
  ],
  'sega-game-gear': [
    { id: 'genesis_plus_gx', name: 'Genesis Plus GX' },
    { id: 'gearsystem', name: 'Gearsystem' },
    { id: 'smsplus', name: 'SMS Plus GX' }
  ]
}

/** Settings key part of each system: core.<key>, gamepad.<key>.<button>. */
export const SYSTEM_KEYS: Record<RomPlatform, string> = {
  snes: 'snes',
  'sega-genesis': 'genesis',
  'sega-master-system': 'sms',
  'sega-game-gear': 'gg'
}

/** Library name of a core id, for remap folders; unknown ids are used as is. */
export function coreName(id: string): string {
  for (const list of Object.values(CORES)) for (const c of list) if (c.id === id) return c.name
  return id
}

/**
 * Buttons of a modern gamepad by position, as RetroArch's RetroPad names them (the key in a
 * .rmp remap file). RetroArch maps each physical controller onto this layout by itself.
 */
export const PAD_BUTTONS: { key: string; title: string }[] = [
  { key: 'b', title: 'Bottom button (Xbox A, PlayStation ✕)' },
  { key: 'a', title: 'Right button (Xbox B, PlayStation ○)' },
  { key: 'y', title: 'Left button (Xbox X, PlayStation □)' },
  { key: 'x', title: 'Top button (Xbox Y, PlayStation △)' },
  { key: 'l', title: 'Left bumper (LB, L1)' },
  { key: 'r', title: 'Right bumper (RB, R1)' },
  { key: 'l2', title: 'Left trigger (LT, L2)' },
  { key: 'r2', title: 'Right trigger (RT, R2)' },
  { key: 'select', title: 'Select / Back' },
  { key: 'start', title: 'Start' }
]

/** RetroPad button ids (libretro RETRO_DEVICE_ID_JOYPAD_*), the values of a remap file. */
const ID = { b: 0, y: 1, select: 2, start: 3, a: 8, x: 9, l: 10, r: 11 } as const

/**
 * The console's own buttons and the RetroPad button each one listens to in the cores above.
 * Genesis Plus GX and PicoDrive: A = Y, B = B, C = A, X = L, Y = X, Z = R, Mode = Select.
 * Master System and Game Gear pads: Button 1 = B, Button 2 = A.
 */
export const CONSOLE_BUTTONS: Record<string, { label: string; id: number }[]> = {
  // Labels are also the stored values; a pad page shows them with the console's name
  // (CONSOLE_PREFIX), so a bare "B" is never taken for a translatable word.
  snes: [
    { label: 'B', id: ID.b },
    { label: 'A', id: ID.a },
    { label: 'Y', id: ID.y },
    { label: 'X', id: ID.x },
    { label: 'L', id: ID.l },
    { label: 'R', id: ID.r },
    { label: 'Select', id: ID.select },
    { label: 'Start', id: ID.start }
  ],
  genesis: [
    { label: 'A', id: ID.y },
    { label: 'B', id: ID.b },
    { label: 'C', id: ID.a },
    { label: 'X', id: ID.l },
    { label: 'Y', id: ID.x },
    { label: 'Z', id: ID.r },
    { label: 'Mode', id: ID.select },
    { label: 'Start', id: ID.start }
  ],
  sms: [
    { label: 'Button 1', id: ID.b },
    { label: 'Button 2', id: ID.a },
    { label: 'Start / Pause', id: ID.start }
  ]
}

/** Shown before a button label in the options: "SNES B", "Genesis C". */
export const CONSOLE_PREFIX: Record<string, string> = { snes: 'SNES', genesis: 'Genesis', sms: '' }

/** Game Gear games use the Master System layout. */
export const GAMEPAD_LAYOUT_OF: Record<RomPlatform, string> = { snes: 'snes', 'sega-genesis': 'genesis', 'sega-master-system': 'sms', 'sega-game-gear': 'sms' }

/** Option values of a button setting: keep the core's default, nothing, or a console button. */
export const PAD_DEFAULT = 'default'
export const PAD_NONE = 'none'

/**
 * Lines of a RetroArch remap file (.rmp) for the chosen layout: one per changed button,
 * for players 1–4. An empty result means the core's default layout.
 * `chosen` maps a RetroPad button key to a console button label, PAD_NONE or PAD_DEFAULT.
 */
export function remapLines(layout: string, chosen: Record<string, unknown>): string[] {
  const buttons = CONSOLE_BUTTONS[layout] ?? []
  const lines: string[] = []
  for (const pad of PAD_BUTTONS) {
    const v = chosen[pad.key]
    if (typeof v !== 'string' || v === PAD_DEFAULT || !v) continue
    const target = v === PAD_NONE ? -1 : buttons.find((b) => b.label === v)?.id
    if (target === undefined) continue
    for (let player = 1; player <= 4; player++) lines.push(`input_player${player}_btn_${pad.key} = "${target}"`)
  }
  return lines
}
