# Liner i18n System

Liner uses a lightweight, modular, compile-time type-safe internationalization system built on TypeScript and Zustand.

## Directory Layout

```
src/i18n/
├── index.ts          # Zustand store, locale detection/persistence, t(), useT(), useI18n()
├── locale.ts         # normalizeLocale(), without React: the desktop client uses it too
├── types.ts          # Locale list, TranslationSchema, TranslationKey, TranslationParams
├── i18n.test.ts      # Key parity, placeholder parity, and runtime tests
└── locales/
    ├── zh-CN/        # Simplified Chinese — source of truth (canonical keys & placeholder types)
    ├── zh-HK/        # Traditional Chinese (Hong Kong)
    ├── zh-TW/        # Traditional Chinese (Taiwan)
    ├── ja/           # Japanese
    ├── ko/           # Korean
    ├── th/           # Thai
    ├── vi/           # Vietnamese
    ├── id/           # Indonesian
    ├── en/           # English
    ├── de/           # German
    ├── fr/           # French
    ├── it/           # Italian
    ├── es/           # Spanish
    ├── pt/           # Portuguese (Brazil)
    └── ru/           # Russian
```

Each locale is split into domain modules (`common`, `library`, `player`, `packaging`, `lyrics`, `settings`, `stats`, `tags`, `desktop`) to keep files small and avoid merge conflicts.

## Usage

Inside React components:

```tsx
import { useT } from '../i18n'

export function Example() {
  const t = useT()
  return <h1>{t('library.cabinet.count', { count: 12 })}</h1>
}
```

Outside React (Zustand stores, `toast()`, utilities):

```ts
import { t } from '../i18n'

toast(t('player.queue.playError', { title: song.title }))
```

## Desktop Client

`desktop.ts` holds the texts only the desktop client has, some of them used by its main process (`desktop/src/messages.ts`). Its `instead` part repeats keys of the other modules: in the desktop client `t()` and `useT()` return that wording for the key. Use it for texts that mention what the desktop does not have (Navidrome, a server, other users), and leave the original as it is.

## Maintenance Guide

### Adding or Renaming a Key
1. Add or update the key in the appropriate domain module under `src/i18n/locales/zh-CN/`.
2. Add the matching key in every other locale under `src/i18n/locales/`.
3. Run `npm run typecheck && npm test` — TypeScript enforces exact key parity and placeholder parameter types, and `i18n.test.ts` checks that every `{placeholder}` matches across all locales and no string is empty.

### Adding a New Locale
1. Add the locale code to `SUPPORTED_LOCALES` and `LOCALE_LIST` in `src/i18n/types.ts`.
2. Create `src/i18n/locales/<locale>/` mirroring `zh-CN/` with `satisfies TranslationSchema`.
3. Register it in `MESSAGES`, `FLAT`, in `src/i18n/index.ts`, `normalizeLocale()` in `src/i18n/locale.ts`, and `desktop/src/messages.ts`.
4. Run `npm run typecheck && npm test`.
