# LaunchPlay

Лаунчер и домашняя библиотека игр. Подключаете JSON-каталог по ссылке, игры описаны манифестами на GitHub или своём файловом сервере, а лаунчер хранит постеры, метаданные и резервные копии сохранений у вас на диске.

> v0.1: только интерфейс на тестовых данных. Установка, запуск и работа с диском — моки.

![Главная](docs/screenshots/home-dark.jpg)

## Стек

- Electron (main: окна, IPC, в будущем диск/загрузки/процессы)
- React 19 + Vite через `electron-vite`, TypeScript
- Тема следует за ОС (`prefers-color-scheme` + `nativeTheme`), на macOS — vibrancy в сайдбаре и системный акцентный цвет

## Запуск

```bash
npm install
npm run dev      # Electron с hot reload
npm run web      # только UI в браузере на http://localhost:5199 (тот же мок-бэкенд)
npm run build    # сборка в out/
npm run typecheck
```

## Структура

```
src/
  main/        процесс Electron: окно, IPC-обработчик API
  preload/     мост window.launchplay (contextBridge)
  shared/
    types.ts   модель данных: Catalog, GameManifest, GameState, SaveBackup, AppSettings, P2P-типы
    api.ts     интерфейс LaunchPlayApi между UI и main
    mock/      фикстуры, процедурные постеры, in-memory бэкенд
  renderer/    React UI: главная, библиотека, страница игры, каталоги, друзья (превью), настройки
docs/
  storage.md   раскладка файлового хранилища
  examples/    пример каталога и манифеста игры
```

Хранилище, форматы каталога и манифеста описаны в [docs/storage.md](docs/storage.md).
