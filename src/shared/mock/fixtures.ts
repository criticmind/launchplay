import { z32encode } from '../share'
import type {
  AppSettings,
  Catalog,
  CatalogSource,
  Friend,
  FriendRequest,
  GameBuild,
  GameManifest,
  GameState,
  SaveBackup
} from '../types'
import { makeArt, type ArtStyle } from './art'

/** All games are fictional. Art is generated (see art.ts). */
interface Seed {
  id: string
  title: string
  tagline: string
  description: string
  /** The same texts in Russian, shown when the UI is in Russian (GameManifest.locales). */
  ru?: { title?: string; tagline: string; description: string }
  developer: string
  publisher?: string
  year: number
  genres: string[]
  tags: string[]
  style: ArtStyle
  sizeGb: number
  version: string
  players?: GameManifest['players']
  age?: string
  /** Platforms with builds. Default: macOS, Windows and Linux. Others show how plugins are chosen. */
  platforms?: string[]
  /** Launch scenarios of the Windows build (see LaunchScenario). */
  launch?: GameBuild['launch']
}

const SEEDS: Seed[] = [
  {
    id: 'io.northlight.starfall-drift',
    title: 'Starfall Drift',
    tagline: 'Solar-sail racing through the asteroid belt',
    description:
      'An arcade racer in open space. Catch the solar wind, cut corners through the debris and race friends in split screen. Every track is generated anew, and your ship is assembled from a hundred parts.',
    ru: {
      tagline: 'Гонки на солнечных парусах через пояс астероидов',
      description:
        'Аркадные гонки в открытом космосе. Ловите солнечный ветер, срезайте путь через обломки и соревнуйтесь с друзьями в разделённом экране. Каждая трасса генерируется заново, а корабль собирается из сотни деталей.'
    },
    developer: 'Northlight Games',
    year: 2025,
    genres: ['racing', 'arcade'],
    tags: ['Co-op', 'Split screen', 'Controller'],
    style: { hue: 28, hue2: 260, motif: 'sun' },
    sizeGb: 6.4,
    version: '1.4.2',
    players: { min: 1, max: 4 },
    age: '7+'
  },
  {
    id: 'dev.mossbyte.hollow-pines',
    platforms: ['windows'],
    // On a Mac the game's own script starts it through whichever Wine is installed.
    launch: { macos: { requires: [['wine', 'whisky']], runner: 'direct', executable: 'wine/run.sh', args: ['--option=100'] } },
    title: 'Hollow Pines',
    tagline: 'A quiet horror story in a snowbound forest',
    description:
      'You are the keeper of a forest station that has lost all contact with the outside world. Explore the woods, repair the equipment and find out what the lights between the trees are at night.',
    ru: {
      tagline: 'Тихий хоррор в заснеженном лесу',
      description:
        'Вы смотритель лесной станции, на которой перестала работать связь. Исследуйте лес, чините оборудование и разбирайтесь, что за огни появляются между деревьями по ночам.'
    },
    developer: 'Mossbyte',
    year: 2024,
    genres: ['horror', 'adventure'],
    tags: ['Atmospheric', 'Story rich'],
    style: { hue: 200, hue2: 190, motif: 'forest' },
    sizeGb: 11.2,
    version: '2.0.1',
    players: { min: 1, max: 1 },
    age: '16+'
  },
  {
    id: 'io.parcelpunk.neon-courier',
    title: 'Neon Courier',
    tagline: 'Delivered in 30 seconds or it is free',
    description:
      'A parkour platformer in a megacity at night. Run across rooftops, dodge drones and deliver parcels before the clock runs out. Leaderboards for every district.',
    ru: {
      tagline: 'Доставка за 30 секунд или бесплатно',
      description:
        'Паркур-платформер в ночном мегаполисе. Бегайте по крышам, уходите от дронов и доставляйте посылки, пока не закончилось время. Таблицы рекордов для каждого района.'
    },
    developer: 'Parcel Punk',
    year: 2026,
    genres: ['action', 'platformer'],
    tags: ['Speedrun', 'Cyberpunk'],
    style: { hue: 310, hue2: 240, motif: 'city' },
    sizeGb: 4.1,
    version: '0.9.7',
    players: { min: 1, max: 1 },
    age: '12+'
  },
  {
    id: 'com.ironworks.ironbound-tactics',
    title: 'Ironbound Tactics',
    tagline: 'Turn-based strategy about the last garrison',
    description:
      'Command a squad of mechanical guardians in turn-based battles on hex maps. Upgrade armor, capture workshops and defend the city under siege.',
    ru: {
      tagline: 'Пошаговая стратегия о последнем гарнизоне',
      description:
        'Командуйте отрядом механических стражей в пошаговых боях на гексагональных картах. Улучшайте броню, захватывайте мастерские и защищайте город от осады.'
    },
    developer: 'Ironworks Studio',
    publisher: 'Anvil Publishing',
    year: 2023,
    genres: ['strategy', 'tactics'],
    tags: ['Turn-based', 'Replayable'],
    style: { hue: 18, hue2: 10, motif: 'grid' },
    sizeGb: 8.9,
    version: '3.2.0',
    players: { min: 1, max: 2, online: true },
    age: '12+'
  },
  {
    id: 'dev.saltwind.tidecaller',
    title: 'Tidecaller',
    tagline: 'Command the tides to save the archipelago',
    description:
      'A puzzle adventure about a lighthouse keeper who can raise and lower the sea. Uncover sunken islands, help the islanders and piece together a map of the ancient world.',
    ru: {
      tagline: 'Управляйте приливами, чтобы спасти архипелаг',
      description:
        'Головоломка-приключение о хранительнице маяка, которая умеет поднимать и опускать море. Открывайте затонувшие острова, помогайте жителям и собирайте карту древнего мира.'
    },
    developer: 'Saltwind',
    year: 2025,
    genres: ['puzzle', 'adventure'],
    tags: ['Relaxing', 'Hand-drawn'],
    style: { hue: 185, hue2: 215, motif: 'waves' },
    sizeGb: 2.7,
    version: '1.1.0',
    players: { min: 1, max: 1 },
    age: '3+'
  },
  {
    id: 'io.crumbs.pixel-kitchen',
    title: 'Pixel Kitchen',
    tagline: 'Chaotic cooking for four',
    description:
      'A co-op kitchen simulator where the stoves move around and the orders never stop. Play with four people on one screen or online.',
    ru: {
      tagline: 'Хаотичная готовка на четверых',
      description:
        'Кооперативный симулятор кухни, где плиты переезжают, а заказы сыплются без остановки. Играйте вчетвером на одном экране или по сети.'
    },
    developer: 'Crumbs Collective',
    year: 2024,
    genres: ['party', 'simulation'],
    tags: ['Co-op', 'Split screen', 'Family'],
    style: { hue: 45, hue2: 350, motif: 'orbs' },
    sizeGb: 1.8,
    version: '1.7.3',
    players: { min: 1, max: 4, online: true },
    age: '3+'
  },
  {
    id: 'com.emberfall.ashen-crown',
    title: 'Ashen Crown',
    tagline: 'An RPG about a crown that burns its owners',
    description:
      'An open world, a branching story and stamina-driven combat. Find the heir of the scorched kingdom or take the crown for yourself.',
    ru: {
      tagline: 'Ролевая игра о короне, которая сжигает своих владельцев',
      description:
        'Открытый мир, нелинейный сюжет и бои, построенные на выносливости. Найдите наследника выжженного королевства или заберите корону себе.'
    },
    developer: 'Emberfall',
    publisher: 'Anvil Publishing',
    year: 2026,
    genres: ['rpg', 'action', 'Soulslike'],
    tags: ['Open world', 'Hard'],
    style: { hue: 12, hue2: 280, motif: 'mountains' },
    sizeGb: 42.5,
    version: '1.0.3',
    players: { min: 1, max: 1 },
    age: '18+'
  },
  {
    id: 'dev.verdant.orbital-gardens',
    title: 'Orbital Gardens',
    tagline: 'Grow a garden on a station by a distant star',
    description:
      'A relaxed building sim: design greenhouses in orbit, breed new plants and keep the crew supplied with oxygen and food.',
    ru: {
      tagline: 'Вырастите сад на станции у далёкой звезды',
      description:
        'Неторопливый симулятор строительства: проектируйте оранжереи на орбите, выводите новые растения и обеспечивайте экипаж кислородом и едой.'
    },
    developer: 'Verdant Labs',
    year: 2025,
    genres: ['simulation', 'strategy'],
    tags: ['Building', 'Relaxing'],
    style: { hue: 140, hue2: 230, motif: 'rings' },
    sizeGb: 3.3,
    version: '0.6.0',
    players: { min: 1, max: 1 },
    age: '3+'
  },
  {
    id: 'io.slipstream.frostline-rally',
    platforms: ['sega-genesis'],
    title: 'Frostline Rally',
    tagline: 'Rally stages above the Arctic Circle',
    description:
      'Realistic rally on ice and snow. Tune studs and suspension, watch the weather and drive night stages with your co-driver.',
    ru: {
      tagline: 'Раллийные спецучастки за полярным кругом',
      description:
        'Реалистичное ралли на льду и снегу. Настраивайте шипы и подвеску, следите за погодой и проходите ночные спецучастки вместе со штурманом.'
    },
    developer: 'Slipstream',
    year: 2024,
    genres: ['racing', 'simulation'],
    tags: ['Steering wheel', 'Realistic'],
    style: { hue: 205, hue2: 220, motif: 'mountains' },
    sizeGb: 18.0,
    version: '2.3.1',
    players: { min: 1, max: 8, online: true },
    age: '3+'
  },
  {
    id: 'dev.lantern.quiet-lighthouse',
    platforms: ['ps1'],
    title: 'The Quiet Lighthouse',
    tagline: 'A short story about one storm',
    description:
      'A two-hour narrative adventure. Reconstruct the events of one night from letters, sounds and traces left in an old lighthouse.',
    ru: {
      tagline: 'Короткая история об одном шторме',
      description:
        'Двухчасовое повествовательное приключение. Восстановите события одной ночи по письмам, звукам и следам, оставленным в старом маяке.'
    },
    developer: 'Lantern House',
    year: 2023,
    genres: ['adventure', 'puzzle'],
    tags: ['Story rich', 'Short'],
    style: { hue: 40, hue2: 215, motif: 'waves' },
    sizeGb: 0.9,
    version: '1.0.0',
    players: { min: 1, max: 1 },
    age: '12+'
  },
  {
    id: 'io.deepcore.rune-miners',
    title: 'Rune Miners',
    tagline: 'Dig deeper before the mine wakes up',
    description:
      'A co-op mining roguelike. Every run changes the mine, and the runes you find give the team new skills.',
    ru: {
      tagline: 'Копайте глубже, пока шахта не проснулась',
      description:
        'Рогалик про кооперативную добычу. Каждая вылазка меняет шахту, а найденные руны дают отряду новые умения.'
    },
    developer: 'Deepcore',
    year: 2026,
    genres: ['roguelike', 'action'],
    tags: ['Co-op', 'Procedural'],
    style: { hue: 265, hue2: 300, motif: 'grid' },
    sizeGb: 2.2,
    version: '0.4.1',
    players: { min: 1, max: 4, online: true },
    age: '12+'
  },
  {
    id: 'com.cloudline.skyward',
    title: 'Skyward',
    tagline: 'Floating islands and mail airships',
    description:
      'Explore the sky in your own airship, deliver mail between islands and find out why the ground below is hidden by clouds.',
    ru: {
      tagline: 'Летающие острова и почтовые дирижабли',
      description:
        'Исследуйте небо на собственном дирижабле, доставляйте почту между островами и узнайте, почему земля внизу скрыта облаками.'
    },
    developer: 'Cloudline',
    year: 2025,
    genres: ['adventure', 'open-world'],
    tags: ['Exploration', 'Relaxing'],
    style: { hue: 195, hue2: 30, motif: 'orbs' },
    sizeGb: 7.5,
    version: '1.2.0',
    players: { min: 1, max: 2 },
    age: '7+'
  }
]

const GB = 1024 ** 3
const now = Date.now()
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

export function manifestFor(seed: Seed): GameManifest {
  const h = hash(seed.id)
  const slug = seed.id.split('.').pop()!
  return {
    schema: 'launchplay.game/v1',
    id: seed.id,
    title: seed.title,
    tagline: seed.tagline,
    description: seed.description,
    ...(seed.ru ? { locales: { ru: seed.ru } } : {}),
    developer: seed.developer,
    publisher: seed.publisher,
    releaseDate: `${seed.year}-0${(h % 9) + 1}-1${h % 9}`,
    genres: seed.genres,
    tags: seed.tags,
    ageRating: seed.age,
    players: seed.players,
    website: `https://${slug}.example.com`,
    media: {
      poster: makeArt(seed.style, 'poster', h, seed.title),
      hero: makeArt(seed.style, 'hero', h),
      screenshots: [1, 2, 3, 4, 5].map((i) =>
        makeArt({ ...seed.style, hue: seed.style.hue + i * 12 }, 'shot', h + i)
      ),
      videos: [
        {
          title: 'Trailer',
          url: `https://github.com/example/${slug}/releases/download/media/trailer.mp4`,
          thumbnail: makeArt(seed.style, 'shot', h + 99)
        }
      ],
      accentColor: `hsl(${seed.style.hue}, 70%, 50%)`
    },
    builds: (seed.platforms ?? ['macos', 'windows', 'linux']).map((platform) =>
      platform === 'sega-genesis' || platform === 'ps1'
        ? {
            platform,
            install: platform === 'ps1' ? 'archive' : 'file',
            version: seed.version,
            url: `https://github.com/example/${slug}/releases/download/v${seed.version}/${slug}.${platform === 'ps1' ? 'zip' : 'md'}`,
            // A cartridge ROM or a CD image.
            sizeBytes: platform === 'ps1' ? 650 * 1024 ** 2 : 4 * 1024 ** 2,
            executable: platform === 'ps1' ? `${slug}.cue` : `${slug}.md`
          }
        : {
            platform,
            arch: platform === 'macos' ? ('universal' as const) : ('x64' as const),
            version: seed.version,
            url: `https://github.com/example/${slug}/releases/download/v${seed.version}/${slug}-${platform}.zip`,
            sizeBytes: Math.round(seed.sizeGb * GB),
            executable: platform === 'windows' ? `${slug}.exe` : platform === 'macos' ? `${seed.title}.app` : slug,
            ...(platform === 'windows' && seed.launch ? { launch: seed.launch } : {})
          }
    ),
    saves: [
      { platform: 'windows', path: `{appData}/${seed.developer}/${seed.title}/Saves/*` },
      { platform: 'macos', path: `{home}/Library/Application Support/${seed.title}/saves/*` },
      { platform: 'linux', path: `{home}/.local/share/${slug}/saves/*` }
    ]
  }
}

export const MANIFESTS: GameManifest[] = SEEDS.map(manifestFor)

const LIB = '~/Games/LaunchPlay'

function installed(id: string, daysAgo: number): GameState['install'] {
  const m = MANIFESTS.find((g) => g.id === id)!
  const b = m.builds[0]
  return {
    kind: 'installed',
    version: b.version,
    path: `${LIB}/${id}`,
    sizeBytes: b.sizeBytes,
    installedAt: ago(daysAgo * 24 * 60)
  }
}

/** Library = games the user added. Others exist only in catalogs. */
export const STATES: GameState[] = ([
  { id: 'io.northlight.starfall-drift', catalogId: 'indie', favorite: true, lastPlayedAt: ago(95), playtimeMinutes: 1840, install: installed('io.northlight.starfall-drift', 30) },
  { id: 'com.emberfall.ashen-crown', catalogId: 'indie', favorite: true, lastPlayedAt: ago(60 * 26), playtimeMinutes: 4210, install: installed('com.emberfall.ashen-crown', 12) },
  { id: 'dev.saltwind.tidecaller', catalogId: 'home', favorite: false, lastPlayedAt: ago(60 * 24 * 3), playtimeMinutes: 380, install: installed('dev.saltwind.tidecaller', 40) },
  { id: 'io.crumbs.pixel-kitchen', catalogId: 'home', favorite: true, lastPlayedAt: ago(60 * 24 * 6), playtimeMinutes: 760, install: installed('io.crumbs.pixel-kitchen', 90) },
  {
    id: 'com.ironworks.ironbound-tactics', catalogId: 'indie', favorite: false, lastPlayedAt: ago(60 * 24 * 14), playtimeMinutes: 2290,
    install: { ...(installed('com.ironworks.ironbound-tactics', 120) as Extract<GameState['install'], { kind: 'installed' }>), kind: 'update-available' as const, version: '3.1.4', latest: '3.2.0' }
  },
  { id: 'dev.mossbyte.hollow-pines', catalogId: 'indie', favorite: false, lastPlayedAt: ago(60 * 24 * 40), playtimeMinutes: 510, install: { kind: 'not-installed' } },
  { id: 'io.slipstream.frostline-rally', catalogId: 'home', favorite: true, playtimeMinutes: 0, install: { kind: 'not-installed' } },
  { id: 'dev.lantern.quiet-lighthouse', catalogId: 'home', favorite: false, lastPlayedAt: ago(60 * 24 * 200), playtimeMinutes: 130, install: { kind: 'not-installed' } },
  { id: 'io.parcelpunk.neon-courier', catalogId: 'indie', favorite: false, playtimeMinutes: 0, install: { kind: 'installing', progress: 0.42, bytesPerSec: 38 * 1024 ** 2 } }
] satisfies Omit<GameState, 'manifestUrl' | 'addedAt'>[] as Omit<GameState, 'manifestUrl' | 'addedAt'>[]).map((s, i) => ({
  ...s,
  manifestUrl: catalogManifestUrl(s.catalogId, s.id),
  addedAt: ago(60 * 24 * (200 - i * 10))
}))

export function catalogManifestUrl(catalogId: string | null, id: string) {
  const slug = id.split('.').pop()
  return catalogId === 'home'
    ? `http://nas.local:8080/games/${slug}/manifest.json`
    : `https://raw.githubusercontent.com/indie-collective/catalog/main/games/${slug}/manifest.json`
}

export const CATALOG_SOURCES: CatalogSource[] = [
  {
    id: 'indie',
    name: 'Indie Collective',
    url: 'https://raw.githubusercontent.com/indie-collective/catalog/main/catalog.json',
    kind: 'remote',
    enabled: true,
    lastSyncedAt: ago(42),
    gameCount: 8,
    status: 'ok'
  },
  {
    id: 'home',
    name: 'Home server',
    url: 'http://nas.local:8080/games/catalog.json',
    kind: 'remote',
    enabled: true,
    lastSyncedAt: ago(60 * 5),
    gameCount: 4,
    status: 'ok'
  }
]

const CATALOG_MEMBERS: Record<string, string[]> = {
  indie: [
    'io.northlight.starfall-drift',
    'com.emberfall.ashen-crown',
    'com.ironworks.ironbound-tactics',
    'dev.mossbyte.hollow-pines',
    'io.parcelpunk.neon-courier',
    'dev.verdant.orbital-gardens',
    'io.deepcore.rune-miners',
    'com.cloudline.skyward'
  ],
  home: [
    'dev.saltwind.tidecaller',
    'io.crumbs.pixel-kitchen',
    'io.slipstream.frostline-rally',
    'dev.lantern.quiet-lighthouse'
  ]
}

export const RETRO_URL = 'https://retro-shelf.example/catalog.json'

/** A catalog that is not connected, for previews: a few games from the fixtures. */
export function retroCatalog(): Catalog {
  const ids = ['dev.lantern.quiet-lighthouse', 'io.deepcore.rune-miners', 'com.cloudline.skyward']
  return {
    schema: 'launchplay.catalog/v2',
    id: 'retro-shelf',
    name: 'Retro Shelf',
    description: 'Old games and demos from the nineties',
    info: { name: 'Retro Shelf', description: 'Old games and demos from the nineties', maintainer: { name: 'Retro Shelf' } },
    updatedAt: ago(60 * 24),
    games: ids.map((id) => {
      const m = MANIFESTS.find((g) => g.id === id)!
      return { id, ref: { kind: 'manifest', url: `https://retro-shelf.example/${id}.json` }, title: m.title, poster: m.media.poster, genres: m.genres }
    })
  }
}

export function catalogFor(source: CatalogSource): Catalog {
  const ids = CATALOG_MEMBERS[source.id] ?? []
  const home = source.id === 'home'
  const description = home ? 'Games from the NAS on the local network' : 'Indie games picked by the community'
  return {
    schema: 'launchplay.catalog/v2',
    id: source.id,
    name: source.name,
    description,
    info: home
      ? { name: source.name, description, maintainer: { name: 'Dima' } }
      : {
          name: source.name,
          description,
          homepage: 'https://github.com/indie-collective/catalog',
          links: [
            { title: 'GitHub', url: 'https://github.com/indie-collective/catalog', kind: 'github' },
            { title: 'Discord', url: 'https://discord.gg/indie-collective', kind: 'discord' }
          ],
          maintainer: { name: 'Indie Collective', url: 'https://github.com/indie-collective' },
          license: 'CC BY 4.0',
          refresh: 3600
        },
    ...(home
      ? {}
      : {
          catalogs: [
            { url: 'http://nas.local:8080/games/catalog.json', name: 'Home server', description: 'Games from the NAS on the local network' },
            { url: RETRO_URL, name: 'Retro Shelf', description: 'Old games and demos from the nineties' }
          ]
        }),
    updatedAt: source.lastSyncedAt ?? ago(0),
    games: ids.map((id, i) => {
      const m = MANIFESTS.find((g) => g.id === id)!
      return {
        id,
        ref: { kind: 'manifest', url: catalogManifestUrl(source.id, id) },
        title: m.title,
        poster: m.media.poster,
        genres: m.genres,
        ...(home ? {} : { security: [{ scanner: 'VirusTotal', result: i === 2 ? ('warning' as const) : ('clean' as const), scannedAt: ago(60 * 24 * (i + 1)) }] })
      }
    })
  }
}

export const SAVE_BACKUPS: SaveBackup[] = [
  { id: 'b-001', gameId: 'com.emberfall.ashen-crown', createdAt: ago(60 * 26), reason: 'auto', gameVersion: '1.0.3', sizeBytes: 48_300_000, fileCount: 12 },
  { id: 'b-002', gameId: 'com.emberfall.ashen-crown', createdAt: ago(60 * 24 * 5), reason: 'manual', gameVersion: '1.0.2', sizeBytes: 45_100_000, fileCount: 11, note: 'Before the final boss' },
  { id: 'b-003', gameId: 'io.northlight.starfall-drift', createdAt: ago(100), reason: 'auto', gameVersion: '1.4.2', sizeBytes: 2_400_000, fileCount: 3 },
  { id: 'b-004', gameId: 'dev.mossbyte.hollow-pines', createdAt: ago(60 * 24 * 40), reason: 'before-uninstall', gameVersion: '2.0.1', sizeBytes: 9_800_000, fileCount: 6 },
  { id: 'b-005', gameId: 'dev.lantern.quiet-lighthouse', createdAt: ago(60 * 24 * 199), reason: 'before-uninstall', gameVersion: '1.0.0', sizeBytes: 640_000, fileCount: 2 }
]

/** A well-formed peer id made from a seed byte, for the mock friends. */
const mockPeer = (seed: number) => z32encode(Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + seed * 29) & 255))

export const FRIENDS: Friend[] = [
  { peerId: mockPeer(1), displayName: 'Anna', addedAt: ago(60 * 24 * 60), online: true, lastSeenAt: ago(0), libraryAt: ago(60 * 5), libraryGames: 3, nowPlaying: { id: 'io.crumbs.pixel-kitchen', title: 'Pixel Kitchen' } },
  { peerId: mockPeer(2), displayName: 'Mike', addedAt: ago(60 * 24 * 30), online: false, lastSeenAt: ago(60 * 24 * 2), awaiting: true },
  { peerId: mockPeer(3), displayName: 'Alex', addedAt: ago(60 * 24 * 10), online: false }
]

export const FRIEND_REQUESTS: FriendRequest[] = [{ peerId: mockPeer(4), displayName: 'Kate', at: ago(12) }]

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  language: 'system',
  libraryPath: LIB,
  dataPath: '~/Library/Application Support/LaunchPlay',
  catalogs: CATALOG_SOURCES,
  saves: {
    backupBeforeUninstall: true,
    autoBackupAfterSession: true,
    restoreOnInstall: 'ask',
    keepBackups: 10
  },
  launch: {
    minimizeOnLaunch: true,
    closeToTray: false,
    startAtLogin: false
  },
  downloads: {
    maxConcurrent: 2,
    limitKbps: null
  },
  gameUpdates: { autoInstall: false },
  updates: {
    autoCheck: true,
    prerelease: false
  },
  social: { displayName: 'Dmitry', showLibrary: true, showNowPlaying: false, directConnections: true, localNetwork: true },
  plugins: {}
}
