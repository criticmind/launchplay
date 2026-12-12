import { describe, expect, it } from 'vitest'
import { remapLines } from '../retroarch'
import { detectRom, mayBeRom, romInArchive, romPlatformByName } from '../roms'

const ascii = (b: Uint8Array, at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)))

/** A Mega Drive ROM: "SEGA MEGA DRIVE" at 0x100. */
function genesis(): Uint8Array {
  const b = new Uint8Array(0x8000)
  ascii(b, 0x100, 'SEGA MEGA DRIVE ')
  return b
}

/** A SNES ROM with a valid internal header at 0x7FC0 (LoROM) or 0xFFC0 (HiROM), optionally behind a 512-byte copier header. */
function snes(base: 0x7fc0 | 0xffc0, copier = false): Uint8Array {
  const skip = copier ? 512 : 0
  const b = new Uint8Array(0x20000 + skip)
  ascii(b, skip + base, 'SUPER GAME           ')
  const checksum = 0x1234
  const at = skip + base
  b[at + 0x1c] = ~checksum & 0xff
  b[at + 0x1d] = (~checksum >> 8) & 0xff
  b[at + 0x1e] = checksum & 0xff
  b[at + 0x1f] = checksum >> 8
  return b
}

/** A Master System / Game Gear ROM: "TMR SEGA" at 0x7FF0, region in the high nibble of 0x7FFF. */
function sega8(region: number): Uint8Array {
  const b = new Uint8Array(0x8000)
  ascii(b, 0x7ff0, 'TMR SEGA')
  b[0x7fff] = (region << 4) | 0x0c
  return b
}

describe('ROM detection', () => {
  it('knows the usual extensions', () => {
    expect(romPlatformByName('Chrono.sfc')).toBe('snes')
    expect(romPlatformByName('Mario (USA).SMC')).toBe('snes')
    expect(romPlatformByName('Sonic.md')).toBe('sega-genesis')
    expect(romPlatformByName('Sonic.gen')).toBe('sega-genesis')
    expect(romPlatformByName('Alex Kidd.sms')).toBe('sega-master-system')
    expect(romPlatformByName('Columns.gg')).toBe('sega-game-gear')
    expect(romPlatformByName('game.bin')).toBeUndefined()
    expect(mayBeRom('game.bin')).toBe(true)
    expect(mayBeRom('game.exe')).toBe(false)
  })

  it('reads the cartridge header', () => {
    expect(detectRom('Sonic.bin', genesis())).toEqual({ platform: 'sega-genesis', by: 'header' })
    expect(detectRom('game.bin', snes(0x7fc0))).toEqual({ platform: 'snes', by: 'header' })
    expect(detectRom('game.bin', snes(0xffc0))).toEqual({ platform: 'snes', by: 'header' })
    const withCopier = snes(0x7fc0, true)
    expect(detectRom('game.smc', withCopier, withCopier.length)).toEqual({ platform: 'snes', by: 'header' })
    expect(detectRom('game.bin', sega8(4))).toEqual({ platform: 'sega-master-system', by: 'header' })
    // The header wins over a wrong extension: a Game Gear region code in a .sms file.
    expect(detectRom('game.sms', sega8(7))).toEqual({ platform: 'sega-game-gear', by: 'header' })
  })

  it('falls back to the extension and ignores what it cannot tell', () => {
    expect(detectRom('homebrew.sfc', new Uint8Array(1024))).toEqual({ platform: 'snes', by: 'extension' })
    expect(detectRom('firmware.bin', new Uint8Array(0x20000))).toBeNull()
    expect(detectRom('notes.txt', genesis())).toBeNull()
  })

  it('finds the one ROM inside an archive', () => {
    expect(romInArchive(['Game (USA)/', 'Game (USA)/Game (USA).sfc', 'Game (USA)/readme.txt'])).toEqual({ entry: 'Game (USA)/Game (USA).sfc', platform: 'snes' })
    expect(romInArchive(['a.md', 'b.md'])).toBeNull()
    expect(romInArchive(['__MACOSX/._a.md', 'a.md'])).toEqual({ entry: 'a.md', platform: 'sega-genesis' })
    expect(romInArchive(['game.exe'])).toBeNull()
  })
})

describe('RetroArch gamepad remaps', () => {
  it('writes only changed buttons, for four players', () => {
    expect(remapLines('genesis', { b: 'default', a: 'default' })).toEqual([])
    const lines = remapLines('genesis', { b: 'A', y: 'none', start: 'Start' })
    // Bottom button presses Genesis A (RetroPad Y = 1); the left button presses nothing.
    expect(lines.filter((l) => l.startsWith('input_player1_'))).toEqual(['input_player1_btn_b = "1"', 'input_player1_btn_y = "-1"', 'input_player1_btn_start = "3"'])
    expect(lines).toHaveLength(12)
    expect(remapLines('snes', { a: 'B' })[0]).toBe('input_player1_btn_a = "0"')
    expect(remapLines('sms', { x: 'Button 2', b: 'Z' })).toHaveLength(4)
  })
})
