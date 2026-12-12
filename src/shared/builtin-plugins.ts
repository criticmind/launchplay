import { HOST_PLATFORM, PLATFORM_NAMES, type PluginDescriptor } from './plugins'
import { CONSOLE_BUTTONS, CONSOLE_PREFIX, CORES, PAD_BUTTONS, PAD_DEFAULT, PAD_NONE, SYSTEM_KEYS } from './retroarch'
import { ROM_PLATFORMS } from './roms'
import type { SettingsNode } from './settings-schema'

/**
 * Descriptors of the plugins that ship with LaunchPlay. The code that runs them lives in
 * src/main/plugins; the descriptors are shared so the browser mock shows the same plugins.
 * Titles are English; the UI translates them like any other string.
 */

export const NATIVE_PLUGIN_ID = 'launchplay.native'
export const WINE_PLUGIN_ID = 'launchplay.wine'
export const METADATA_PLUGIN_ID = 'launchplay.metadata'
export const RETROARCH_PLUGIN_ID = 'launchplay.retroarch'

export const NATIVE_PLUGIN: PluginDescriptor = {
  id: NATIVE_PLUGIN_ID,
  name: 'Native games',
  version: '1.0.0',
  description: 'Installs and runs games made for this operating system.',
  author: 'LaunchPlay',
  platforms: [HOST_PLATFORM],
  installMethods: ['archive', 'file'],
  // A flat list of options: the simplest form of a settings schema.
  settings: {
    version: 1,
    children: [
      {
        type: 'boolean',
        key: 'verifyChecksums',
        title: 'Verify downloads',
        description: 'Check the SHA-256 sum from the manifest before installing',
        default: true
      },
      {
        type: 'string',
        key: 'wrapper',
        title: 'Launch through a command',
        description: 'Runs games as "<command> game", e.g. gamemoderun or mangohud',
        placeholder: 'gamemoderun'
      },
      {
        type: 'list',
        key: 'env',
        title: 'Environment variables',
        description: 'One NAME=value per line, set for every game',
        placeholder: 'SDL_VIDEODRIVER=wayland'
      }
    ]
  }
}

export const WINE_PLUGIN: PluginDescriptor = {
  id: WINE_PLUGIN_ID,
  name: 'Wine',
  version: '1.0.0',
  description: 'Runs Windows games on macOS and Linux through Wine.',
  author: 'LaunchPlay',
  homepage: 'https://www.winehq.org',
  aliases: ['wine'],
  platforms: ['windows'],
  hosts: ['macos', 'linux'],
  installMethods: ['archive', 'file'],
  // A hierarchical schema: tabs, groups and a nested page.
  settings: {
    version: 1,
    children: [
      {
        type: 'tabs',
        tabs: [
          {
            id: 'general',
            title: 'General',
            children: [
              {
                type: 'path',
                key: 'binary',
                title: 'Wine executable',
                description: 'Leave empty to use wine64 or wine from PATH',
                pick: 'file',
                placeholder: 'wine64'
              },
              {
                type: 'group',
                title: 'Prefix',
                description: 'A prefix is a separate Windows environment: registry, drive C:, installed runtimes.',
                children: [
                  {
                    type: 'select',
                    key: 'prefix.mode',
                    title: 'Prefixes',
                    display: 'segmented',
                    default: 'per-game',
                    options: [
                      { value: 'per-game', label: 'One per game' },
                      { value: 'shared', label: 'Shared' }
                    ]
                  },
                  {
                    type: 'path',
                    key: 'prefix.root',
                    title: 'Prefix folder',
                    description: 'Leave empty to keep prefixes in the LaunchPlay data folder',
                    pick: 'folder'
                  },
                  {
                    type: 'boolean',
                    key: 'prefix.removeOnUninstall',
                    title: 'Delete the prefix when uninstalling',
                    description: 'Saves kept inside the prefix are deleted with it',
                    default: false,
                    when: { key: 'prefix.mode', equals: 'per-game' }
                  }
                ]
              }
            ]
          },
          {
            id: 'graphics',
            title: 'Graphics',
            children: [
              {
                type: 'group',
                title: 'Direct3D',
                children: [
                  {
                    type: 'boolean',
                    key: 'graphics.dxvk', perGame: true,
                    title: 'Prefer DXVK',
                    description: 'Use the DXVK DLLs installed in the prefix for Direct3D 9–11 (Vulkan)',
                    default: false
                  }
                ]
              },
              {
                type: 'page',
                id: 'virtual-desktop',
                title: 'Virtual desktop',
                description: 'Runs the game inside a window that acts as a Windows desktop. Helps games that change the screen resolution.',
                summaryKey: 'desktop.enabled',
                children: [
                  { type: 'boolean', key: 'desktop.enabled', perGame: true, title: 'Use a virtual desktop', default: false },
                  {
                    type: 'select',
                    key: 'desktop.size', perGame: true,
                    title: 'Desktop size',
                    default: '1920x1080',
                    when: { key: 'desktop.enabled', equals: true },
                    options: [
                      { value: '1280x720', label: '1280 × 720' },
                      { value: '1600x900', label: '1600 × 900' },
                      { value: '1920x1080', label: '1920 × 1080' },
                      { value: '2560x1440', label: '2560 × 1440' }
                    ]
                  }
                ]
              }
            ]
          },
          {
            id: 'advanced',
            title: 'Advanced',
            children: [
              {
                type: 'group',
                title: 'Synchronization',
                children: [
                  { type: 'boolean', key: 'sync.esync', perGame: true, title: 'Esync', description: 'Faster thread synchronization (WINEESYNC=1)', default: true },
                  { type: 'boolean', key: 'sync.fsync', perGame: true, title: 'Fsync', description: 'Linux kernels with futex2 (WINEFSYNC=1)', default: false }
                ]
              },
              {
                type: 'select',
                key: 'debug', perGame: true,
                title: 'Wine log',
                default: 'off',
                options: [
                  { value: 'off', label: 'Off' },
                  { value: 'errors', label: 'Errors' },
                  { value: 'verbose', label: 'Verbose' }
                ]
              },
              {
                type: 'list',
                key: 'env',
                title: 'Environment variables',
                description: 'One NAME=value per line',
                placeholder: 'DXVK_HUD=fps'
              }
            ]
          }
        ]
      }
    ]
  }
}

export const METADATA_PLUGIN: PluginDescriptor = {
  id: METADATA_PLUGIN_ID,
  name: 'Game details lookup',
  version: '1.0.0',
  description: 'Finds titles, descriptions, posters, screenshots, videos and genres of games in sources you add.',
  author: 'LaunchPlay',
  provides: ['metadata'],
  platforms: [],
  installMethods: [],
  settings: {
    version: 1,
    children: [
      {
        type: 'group',
        title: 'Sources',
        description: 'Each source is a link that answers in the LaunchPlay metadata format (launchplay.metadata/v1).',
        children: [
          {
            type: 'list',
            key: 'sources',
            title: 'Source links',
            description: 'One link per line. {{query}} is replaced with the search text, {{game_name}} with the game title, {{slug}} with the title as a-file-name. Lines starting with # are skipped.',
            placeholder: 'https://example.com/api/games?search={{query}}'
          }
        ]
      },
      {
        type: 'group',
        title: 'Search',
        children: [
          { type: 'boolean', key: 'searchOnImport', title: 'Search when adding a game from disk', default: true },
          { type: 'number', key: 'maxResults', title: 'Results per source', default: 10, min: 1, max: 50 },
          { type: 'number', key: 'timeout', title: 'Wait for a source', default: 15, min: 2, max: 120, unit: 's' }
        ]
      }
    ]
  }
}

/** One core choice per system: automatic (the first installed, best first), a known core, or a file. */
const coreNodes: SettingsNode[] = ROM_PLATFORMS.flatMap((platform): SettingsNode[] => {
  const key = SYSTEM_KEYS[platform]
  return [
    {
      type: 'select',
      key: `core.${key}`,
      title: PLATFORM_NAMES[platform],
      default: 'auto',
      options: [
        { value: 'auto', label: 'Automatic' },
        ...CORES[platform].map((c) => ({ value: c.id, label: c.name })),
        { value: 'custom', label: 'Core file…' }
      ]
    },
    {
      type: 'path',
      key: `coreFile.${key}`,
      title: 'Core file',
      description: 'A *_libretro file (.dylib, .so or .dll)',
      pick: 'file',
      when: { key: `core.${key}`, equals: 'custom' }
    }
  ]
})

/** A page per gamepad layout: which console button each physical button presses. */
const gamepadPage = (layout: string, id: string, title: string): SettingsNode => ({
  type: 'page',
  id,
  title,
  children: PAD_BUTTONS.map((pad) => ({
    type: 'select',
    key: `gamepad.${layout}.${pad.key}`,
    perGame: true,
    title: pad.title,
    default: PAD_DEFAULT,
    options: [
      { value: PAD_DEFAULT, label: 'Default' },
      ...CONSOLE_BUTTONS[layout].map((b) => ({ value: b.label, label: CONSOLE_PREFIX[layout] ? `${CONSOLE_PREFIX[layout]} ${b.label}` : b.label })),
      { value: PAD_NONE, label: 'Nothing' }
    ]
  }))
})

export const RETROARCH_PLUGIN: PluginDescriptor = {
  id: RETROARCH_PLUGIN_ID,
  name: 'Retro consoles (RetroArch)',
  version: '1.0.0',
  description: 'Runs Super Nintendo, Sega Genesis / Mega Drive, Master System and Game Gear ROMs with RetroArch and its cores.',
  author: 'LaunchPlay',
  homepage: 'https://www.retroarch.com',
  aliases: ['retroarch'],
  platforms: [...ROM_PLATFORMS],
  installMethods: ['file', 'archive'],
  settings: {
    version: 1,
    children: [
      {
        type: 'tabs',
        tabs: [
          {
            id: 'general',
            title: 'General',
            children: [
              {
                type: 'path',
                key: 'retroarch',
                title: 'RetroArch executable',
                description: 'Leave empty to find RetroArch in PATH or where it is usually installed',
                pick: 'file',
                placeholder: 'retroarch'
              },
              {
                type: 'path',
                key: 'coresDir',
                title: 'Cores folder',
                description: 'Leave empty to use the cores folder of RetroArch',
                pick: 'folder'
              },
              { type: 'boolean', key: 'fullscreen', perGame: true, title: 'Fullscreen', default: true },
              {
                type: 'list',
                key: 'extraArgs',
                title: 'Extra arguments',
                description: 'One argument per line, passed to RetroArch before the game',
                placeholder: '--verbose'
              }
            ]
          },
          {
            id: 'cores',
            title: 'Cores',
            children: [
              {
                type: 'group',
                title: 'Emulator per system',
                description: 'A core is the emulator RetroArch runs. Install cores in RetroArch: Main Menu → Online Updater → Core Downloader.',
                children: coreNodes
              }
            ]
          },
          {
            id: 'gamepad',
            title: 'Gamepad',
            children: [
              {
                type: 'group',
                description:
                  'RetroArch sets up known gamepads by itself. Here you can change which console button each gamepad button presses. While a changed layout is in use, RetroArch does not save its own settings on exit.',
                children: [
                  gamepadPage('snes', 'gamepad-snes', 'Super Nintendo'),
                  gamepadPage('genesis', 'gamepad-genesis', 'Sega Genesis / Mega Drive'),
                  gamepadPage('sms', 'gamepad-sms', 'Master System and Game Gear')
                ]
              }
            ]
          }
        ]
      }
    ]
  }
}

export const BUILTIN_PLUGINS: PluginDescriptor[] = [NATIVE_PLUGIN, WINE_PLUGIN, RETROARCH_PLUGIN, METADATA_PLUGIN]
