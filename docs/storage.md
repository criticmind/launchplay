# Локальное хранилище LaunchPlay

Всё, что лаунчер знает об игре, лежит на диске обычными файлами: JSON + медиа. Никакой базы данных, поэтому папку можно бэкапить, синхронизировать и читать руками. Типы описаны в [`src/shared/types.ts`](../src/shared/types.ts).

В v1 UI работает на моках (`src/shared/mock`), но форма данных уже совпадает с этой раскладкой.

## Папка данных (`settings.dataPath`)

По умолчанию — системная папка данных приложения (`app.getPath('userData')`):
macOS `~/Library/Application Support/LaunchPlay`, Windows `%APPDATA%\LaunchPlay`, Linux `~/.config/LaunchPlay`.

```
LaunchPlay/
├── settings.json                  # AppSettings: тема, пути, каталоги, политика сохранений
├── library.json                   # индекс: [{ id, addedAt }] — порядок и быстрый старт
├── catalogs/
│   └── <catalogId>/
│       ├── source.json            # CatalogSource: url, имя, статус синхронизации
│       └── catalog.json           # последняя скачанная копия Catalog (работает офлайн)
├── games/
│   └── <gameId>/                  # gameId — стабильный id из манифеста, напр. com.emberfall.ashen-crown
│       ├── manifest.json          # копия GameManifest; ссылки на медиа переписаны на локальные файлы
│       ├── manifest.source.json   # оригинальный манифест как он пришёл (для diff при обновлении)
│       ├── state.json             # GameState: избранное, lastPlayedAt, playtime, install, hidden
│       └── media/
│           ├── poster.jpg         # 2:3
│           ├── hero.jpg           # 16:9, фон детальной страницы и главной
│           ├── logo.png           # опционально
│           ├── screenshots/01.jpg …
│           └── videos/            # трейлеры кэшируются по требованию, не заранее
├── saves/
│   └── <gameId>/
│       └── <backupId>/            # backupId = ISO-время, напр. 2026-12-06T20-49-00Z
│           ├── backup.json        # SaveBackup: причина, версия игры, размер, заметка
│           └── files/             # копия файлов по путям из manifest.saves
├── downloads/                     # временные архивы, удаляются после распаковки
└── peers/                         # зарезервировано под P2P (ключи, друзья), пока пусто
```

## Папка библиотеки (`settings.libraryPath`)

Сами игры ставятся отдельно, чтобы их можно было держать на другом диске:

```
~/Games/LaunchPlay/
└── <gameId>/                      # содержимое архива сборки; запускается build.executable
```

## Правила

- **Медиа всегда локальные.** При добавлении игры постер, hero и скриншоты скачиваются в `games/<id>/media/`. UI читает их через свой протокол (`lp-media://<gameId>/poster.jpg`), поэтому библиотека выглядит полной и без сети.
- **Удаление игры не трогает метаданные.** `uninstall` удаляет только папку из библиотеки и ставит `install.kind = 'not-installed'`. Игра остаётся на полке с постером и статистикой.
- **Сохранения живут отдельно от игры.** Пути берутся из `manifest.saves` с подстановками `{home}`, `{appData}`, `{documents}`, `{installDir}`.
  - перед удалением игры делается копия (`reason: 'before-uninstall'`), если включено `saves.backupBeforeUninstall`;
  - после игровой сессии — `reason: 'auto'`, если включено `saves.autoBackupAfterSession`;
  - перед восстановлением текущие файлы тоже копируются (`reason: 'before-restore'`), чтобы восстановление можно было откатить;
  - при установке, если есть копии, лаунчер спрашивает, восстанавливать ли их (`saves.restoreOnInstall`: `ask | always | never`);
  - хранится не больше `saves.keepBackups` копий на игру; ручные копии не удаляются автоматически.
- **Убрать из библиотеки** = удалить `games/<id>/`. Папка `saves/<id>/` остаётся, пока пользователь не удалит её явно.

## Каталог и манифест

- Каталог: [`examples/catalog.example.json`](examples/catalog.example.json) — список игр со ссылками на манифесты. Поля `title`, `poster`, `genres` в записи необязательны и нужны, чтобы показать каталог до скачивания манифестов.
- Манифест игры: [`examples/manifest.example.json`](examples/manifest.example.json) — описание, жанры, разработчик, медиа, сборки по платформам и пути сохранений.

Манифест может лежать в репозитории на GitHub (`raw.githubusercontent.com/...`), в релизе или на любом HTTP-сервере, в том числе на NAS в локальной сети.

## На будущее: P2P между друзьями

Типы `PeerIdentity`, `Friend`, `LibraryShare` уже есть. Идея: друзья соединяются напрямую (без нашего сервера) и обмениваются только **ссылками** — каталогами и записями `CatalogEntry`. Получатель обрабатывает `LibraryShare` так же, как каталог. Игры и сохранения по этому каналу не передаются. Ключи и список друзей будут лежать в `peers/`.
