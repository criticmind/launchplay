# Example plugins

External LaunchPlay plugins described by a `plugin.json`, no code. Install one in **Settings → Plugins → Install plugin** by choosing its folder. The format is documented in [docs/plugins.md](../docs/plugins.md).

| Folder | Runs | Needs |
| --- | --- | --- |
| [`retroarch-genesis`](retroarch-genesis/plugin.json) | `sega-genesis`, `sega-master-system` ROMs | [RetroArch](https://www.retroarch.com) with the Genesis Plus GX core |
| [`duckstation-ps1`](duckstation-ps1/plugin.json) | `ps1` disc images | [DuckStation](https://www.duckstation.org) |

Super Nintendo and Sega (Genesis, Master System, Game Gear) ROMs no longer need `retroarch-genesis`: the built-in **Retro consoles (RetroArch)** plugin runs them, picks the cores and sets the gamepad layout. The example stays as a model for `plugin.json` plugins.

The emulators themselves are not bundled: install them separately, then the plugin finds them in `PATH`, in their default install folder, or at the path set in the plugin's settings.
