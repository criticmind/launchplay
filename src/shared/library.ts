import type { GameState, ImportedFrom, ImportKind } from './types'

/**
 * Archives and installers are installer files: the game can be installed from them again.
 * So is a ROM: it is the whole game, and copying it again installs it.
 */
export const isInstallFilesKind = (kind: ImportKind) => kind === 'archive' || kind === 'installer' || kind === 'rom'

/**
 * Folders, .app bundles and ROMs can be registered where they are (a ROM collection stays in
 * its folder); everything else is copied or unpacked.
 */
export const canStayInPlace = (kind: ImportKind) => kind === 'folder' || kind === 'app-bundle' || kind === 'rom'

/** The `importedFrom` record for an import request, with the mode that was actually used. */
export function importRecord(req: { path: string; kind: ImportKind; mode: 'copy' | 'in-place' }, importedAt: string): ImportedFrom {
  return {
    path: req.path,
    kind: req.kind,
    importedAt,
    mode: req.mode === 'in-place' && canStayInPlace(req.kind) ? 'in-place' : 'copy',
    hasInstallFiles: isInstallFilesKind(req.kind)
  }
}

/**
 * Fills `mode` and `hasInstallFiles` of entries imported before they were stored.
 * `insideLibrary` tells whether a path is inside the library folder (copied there).
 * Returns true when the state changed.
 */
export function migrateImportedFrom(state: GameState, insideLibrary: (path: string) => boolean): boolean {
  const from = state.importedFrom
  if (!from || (from.mode && from.hasInstallFiles !== undefined)) return false
  if (!from.mode) {
    const st = state.install
    const path = st.kind === 'installed' || st.kind === 'update-available' ? st.path : undefined
    from.mode = path && canStayInPlace(from.kind) && !insideLibrary(path) ? 'in-place' : 'copy'
  }
  from.hasInstallFiles ??= isInstallFilesKind(from.kind)
  return true
}

/** The installed game runs from the user's own folder, which LaunchPlay must not delete. */
export function isKeptInPlace(state: GameState): boolean {
  const st = state.install
  return state.importedFrom?.mode === 'in-place' && (st.kind === 'installed' || st.kind === 'update-available')
}

/**
 * The game can be installed again after uninstalling: catalog games download again, games added
 * from disk only when they came with installer files. A plain copy (folder, executable, .app)
 * has nothing to install from.
 */
export function canInstallAgain(state: GameState): boolean {
  if (state.manifestUrl !== 'local:') return true
  const from = state.importedFrom
  return Boolean(from && (from.hasInstallFiles ?? isInstallFilesKind(from.kind)))
}
