import { BUILTIN_PLUGINS, NATIVE_PLUGIN_ID } from '../builtin-plugins'
import type { PluginDescriptor, PluginInfo, PluginStatus } from '../plugins'
import type { Platform } from '../types'

/** Mirror of plugins/retroarch-genesis/plugin.json, so the browser mock shows an external plugin. */
const GENESIS: PluginDescriptor = {
  id: 'community.retroarch-genesis',
  name: 'Sega Genesis (RetroArch)',
  version: '1.0.0',
  description: 'Runs Sega Genesis / Mega Drive and Master System ROMs with RetroArch and the Genesis Plus GX core.',
  author: 'LaunchPlay examples',
  homepage: 'https://www.retroarch.com',
  platforms: ['sega-genesis', 'sega-master-system'],
  hosts: ['macos', 'linux', 'windows'],
  installMethods: ['file', 'archive'],
  settings: {
    version: 1,
    children: [
      {
        type: 'group',
        title: 'RetroArch',
        children: [
          { type: 'path', key: 'retroarch', title: 'RetroArch executable', description: 'Leave empty to find it in PATH or the default install folder', pick: 'file' },
          { type: 'path', key: 'core', title: 'Genesis Plus GX core', description: "The genesis_plus_gx_libretro file from RetroArch's cores folder", pick: 'file' }
        ]
      },
      {
        type: 'group',
        title: 'Video',
        children: [
          { type: 'boolean', key: 'fullscreen', title: 'Fullscreen', default: true },
          {
            type: 'page',
            id: 'advanced',
            title: 'Advanced',
            children: [
              { type: 'path', key: 'config', title: 'Extra config file', description: "Appended to RetroArch's config (--appendconfig)", pick: 'file' },
              { type: 'list', key: 'extraArgs', title: 'Extra arguments', description: 'One argument per line', placeholder: '--verbose' }
            ]
          }
        ]
      }
    ]
  }
}

/** Plugins as the mock reports them: Wine is pretended installed on macOS and Linux. */
export function mockPlugins(host: Platform): PluginInfo[] {
  const status = (d: PluginDescriptor): PluginStatus => (d.hosts && !d.hosts.includes(host) ? { state: 'unsupported-host' } : { state: 'ready' })
  return [
    ...BUILTIN_PLUGINS.map((d): PluginInfo => ({
      ...structuredClone(d),
      kind: 'builtin',
      ...(d.id === NATIVE_PLUGIN_ID ? { required: true } : {}),
      enabled: true,
      status: status(d)
    })),
    { ...structuredClone(GENESIS), kind: 'external', enabled: true, status: status(GENESIS), path: '~/Library/Application Support/LaunchPlay/plugins/community.retroarch-genesis' }
  ]
}
