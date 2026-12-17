# App updates

LaunchPlay updates itself from the GitHub Releases of this repository
(`criticmind/launchplay`, see `.github/workflows/release.yml`).

## What the user sees

- LaunchPlay checks for a new release 10 seconds after start and then every 6 hours
  (Settings → Updates → "Check for updates automatically"; "Offer beta versions" adds pre-releases).
- When a newer release exists, the sidebar shows "New version X.Y.Z". It opens the update page:
  the release name, version, date, download size and the release notes (Markdown from GitHub).
- Nothing is downloaded until the user presses **Update now**. Download progress shows on the page
  and in the sidebar; then the file is checked, installed, and LaunchPlay restarts.

## How it installs

| System | Release asset | How it is applied |
| --- | --- | --- |
| macOS | `LaunchPlay-X.Y.Z-macos-universal.zip` | Unpacked with `ditto`; a small script swaps the `.app` bundle after LaunchPlay quits, clears the quarantine flag and opens it again. Works with unsigned builds. |
| Windows | `LaunchPlay-X.Y.Z-windows-setup.exe` | The NSIS installer runs silently over the installed app (`--updated /S --force-run`) and starts it again. |
| Linux | `LaunchPlay-X.Y.Z-linux-x86_64.AppImage` | The running AppImage file is replaced and started again. |

Every download is checked against `SHA256SUMS.txt` of the release; a mismatch stops the update.

When LaunchPlay cannot replace itself, the page offers **Download from GitHub** instead:
running from source (`npm run dev`), the Linux tar.gz build, or an app folder that is not writable
(on macOS, an app opened straight from Downloads runs from a read-only copy: move it to Applications).

## Release rules

- Tag `vX.Y.Z` (semver). Tags with a suffix (`v0.3.0-beta.1`) are pre-releases and are offered
  only with "Offer beta versions" on, or to users already running a pre-release.
- Drafts are ignored. Keep the asset names from `electron-builder.yml`.
- The update page shows the release notes. Write them in `docs/releases/vX.Y.Z.md` before
  tagging; the release workflow publishes that file as the notes.

## Environment variables

- `LAUNCHPLAY_UPDATE_REPO=owner/name`: take releases from another repository (forks, tests).
- `LAUNCHPLAY_UPDATE_TOKEN=<token>`: GitHub token for a private repository. Without it, update
  checks of a private repository fail (GitHub answers 404 to anonymous requests).
- `LAUNCHPLAY_UPDATE_CHECK=0`: no automatic checks.

## Code

- `src/shared/updates.ts`: types, version order, release and asset choice, checksum parsing.
- `src/main/updater/`: the updater service (check, download, verify) and the per-system install step.
- `src/renderer/src/pages/UpdatePage.tsx`, `components/UpdateChip.tsx`: the page and the sidebar block.
- `src/shared/mock/updates.ts`: a fake release for the in-browser UI.
