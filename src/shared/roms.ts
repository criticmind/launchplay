/*
 * Recognizes console ROM files when a game is added from disk: by file extension, and by the
 * cartridge header where the extension says nothing (.bin) or could be wrong.
 * Pure functions: the caller reads the first bytes of the file (ROM_HEADER_BYTES).
 */

/** Systems whose ROMs LaunchPlay recognizes; ids are manifest platform ids. */
export type RomPlatform = 'snes' | 'sega-genesis' | 'sega-master-system' | 'sega-game-gear'

export const ROM_PLATFORMS: RomPlatform[] = ['snes', 'sega-genesis', 'sega-master-system', 'sega-game-gear']

/** Extensions that name one system. */
const BY_EXTENSION: Record<string, RomPlatform> = {
  sfc: 'snes',
  smc: 'snes',
  swc: 'snes',
  fig: 'snes',
  md: 'sega-genesis',
  gen: 'sega-genesis',
  smd: 'sega-genesis',
  sms: 'sega-master-system',
  gg: 'sega-game-gear'
}

/** Extensions used by ROMs of several systems: only the header can tell. */
const AMBIGUOUS = new Set(['bin', 'rom'])

/** How many bytes of a file detectRom wants: enough for a HiROM SNES header behind a 512-byte copier header. */
export const ROM_HEADER_BYTES = 0x10000 + 0x200

export interface RomInfo {
  platform: RomPlatform
  /** How it was recognized: the cartridge header is a stronger sign than the name. */
  by: 'header' | 'extension'
}

const extOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''

/** The system a file name points to, without looking inside. Ambiguous extensions give undefined. */
export function romPlatformByName(name: string): RomPlatform | undefined {
  return BY_EXTENSION[extOf(name)]
}

/** Whether the file name could be a ROM, so its header is worth reading. */
export function mayBeRom(name: string): boolean {
  const ext = extOf(name)
  return ext in BY_EXTENSION || AMBIGUOUS.has(ext)
}

/**
 * Recognizes a ROM by name and, when given, its first bytes. The header wins over the extension
 * (a Genesis game saved as .bin, a Game Gear game named .sms); a known extension is enough when
 * the header says nothing, because many dumps and homebrew ROMs have no standard header.
 */
export function detectRom(name: string, head?: Uint8Array, fileSize?: number): RomInfo | null {
  const byName = romPlatformByName(name)
  if (!byName && !AMBIGUOUS.has(extOf(name))) return null
  const byHeader = head ? headerPlatform(head, fileSize ?? head.length) : undefined
  if (byHeader) return { platform: byHeader, by: 'header' }
  return byName ? { platform: byName, by: 'extension' } : null
}

function headerPlatform(head: Uint8Array, size: number): RomPlatform | undefined {
  if (isGenesis(head)) return 'sega-genesis'
  const sega8 = segaMasterSystemOrGameGear(head)
  if (sega8) return sega8
  if (isSnes(head, size)) return 'snes'
  return undefined
}

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len))

/** Mega Drive / Genesis: "SEGA" in the system name at 0x100 ("SEGA MEGA DRIVE", "SEGA GENESIS"). */
function isGenesis(b: Uint8Array): boolean {
  if (b.length < 0x110) return false
  // .smd dumps are interleaved behind a 512-byte header: bytes 8 and 9 are 0xAA 0xBB.
  if (b[8] === 0xaa && b[9] === 0xbb && b[10] === 0x06) return true
  return ascii(b, 0x100, 16).includes('SEGA')
}

/**
 * Master System and Game Gear: "TMR SEGA" at 0x7FF0 (or 0x3FF0 / 0x1FF0 in small ROMs).
 * The high nibble of the last header byte is the region: 3–4 Master System, 5–7 Game Gear.
 */
function segaMasterSystemOrGameGear(b: Uint8Array): RomPlatform | undefined {
  for (const at of [0x7ff0, 0x3ff0, 0x1ff0]) {
    if (b.length < at + 16 || ascii(b, at, 8) !== 'TMR SEGA') continue
    const region = b[at + 15] >> 4
    if (region >= 5 && region <= 7) return 'sega-game-gear'
    return 'sega-master-system'
  }
  return undefined
}

/**
 * Super Nintendo: the internal header at 0x7FC0 (LoROM) or 0xFFC0 (HiROM), after an optional
 * 512-byte copier header. Its checksum and checksum complement add up to 0xFFFF, and the
 * title is printable ASCII.
 */
function isSnes(b: Uint8Array, size: number): boolean {
  const skip = size % 1024 === 512 ? 512 : 0
  for (const base of [0x7fc0, 0xffc0]) {
    const at = skip + base
    if (b.length < at + 32) continue
    const complement = b[at + 0x1c] | (b[at + 0x1d] << 8)
    const checksum = b[at + 0x1e] | (b[at + 0x1f] << 8)
    if ((complement ^ checksum) !== 0xffff) continue
    const title = b.subarray(at, at + 21)
    if (title.every((c) => c >= 0x20 && c < 0x7f) && /[A-Za-z0-9]/.test(ascii(b, at, 21))) return true
  }
  return false
}

/**
 * For an archive: the one ROM inside it, so a "Game (USA).zip" holding "Game (USA).sfc" is
 * recognized too. Notes and readmes next to it are ignored; several ROMs mean it is a collection.
 */
export function romInArchive(entries: string[]): { entry: string; platform: RomPlatform } | null {
  const files = entries.filter((e) => !e.endsWith('/') && !/(^|\/)(__MACOSX|\.)/.test(e))
  const roms = files.flatMap((entry) => {
    const platform = romPlatformByName(entry)
    return platform ? [{ entry, platform }] : []
  })
  return roms.length === 1 ? roms[0] : null
}
