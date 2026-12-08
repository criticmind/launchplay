import type { ImportKind } from './types'

/* Helpers for games added from disk: guess the kind of input and a title from a file name. */

const ARCHIVE = /\.(zip|7z|rar|tar|tgz|tar\.gz|tar\.xz)$/i
const INSTALLER = /\.(msi|dmg|pkg|deb|rpm)$/i
const EXECUTABLE = /\.(exe|appimage|sh|x86_64|bat)$/i

export function detectKind(name: string, isDirectory?: boolean): ImportKind {
  if (/\.app$/i.test(name)) return 'app-bundle'
  if (ARCHIVE.test(name)) return 'archive'
  if (INSTALLER.test(name)) return 'installer'
  if (EXECUTABLE.test(name)) return 'executable'
  if (isDirectory || !/\.[a-z0-9]{1,5}$/i.test(name)) return 'folder'
  return 'executable'
}

/** "rune-miners-v0.4.1-win64.zip" -> { title: "Rune Miners", version: "0.4.1" } */
export function parseName(name: string, isDirectory = false): { title: string; version?: string } {
  // A folder has no extension to strip: "Rune Miners v0.4.1" keeps its version.
  let base = isDirectory ? name : name.replace(/\.(tar\.gz|tar\.xz|[a-z0-9]{1,8})$/i, '')
  const version = base.match(/v?(\d+(?:\.\d+){1,3})/i)?.[1]
  base = base
    .replace(/[-_ ]?v?\d+(\.\d+){1,3}.*/i, '')
    .replace(/[-_ ](win(32|64)?|windows|mac(os)?|osx|linux|x64|x86|arm64|setup|installer|portable)\b.*/i, '')
    .replace(/[-_.]+/g, ' ')
    .trim()
  const title = base.replace(/(^|\s)\S/g, (c) => c.toUpperCase()).replace(/([a-z])([A-Z])/g, '$1 $2') || name
  return { title, version }
}

export function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-|-$/g, '') || 'game'
}
