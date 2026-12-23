import { app } from 'electron'
import { readConfig } from './config'
import { isSupportedLocale, normalizeLocale } from '../../web/src/i18n/locale'
import { desktop as de } from '../../web/src/i18n/locales/de/desktop'
import { desktop as en } from '../../web/src/i18n/locales/en/desktop'
import { desktop as es } from '../../web/src/i18n/locales/es/desktop'
import { desktop as fr } from '../../web/src/i18n/locales/fr/desktop'
import { desktop as id } from '../../web/src/i18n/locales/id/desktop'
import { desktop as it } from '../../web/src/i18n/locales/it/desktop'
import { desktop as ja } from '../../web/src/i18n/locales/ja/desktop'
import { desktop as ko } from '../../web/src/i18n/locales/ko/desktop'
import { desktop as pt } from '../../web/src/i18n/locales/pt/desktop'
import { desktop as ru } from '../../web/src/i18n/locales/ru/desktop'
import { desktop as th } from '../../web/src/i18n/locales/th/desktop'
import { desktop as vi } from '../../web/src/i18n/locales/vi/desktop'
import { desktop as zhCN } from '../../web/src/i18n/locales/zh-CN/desktop'
import { desktop as zhHK } from '../../web/src/i18n/locales/zh-HK/desktop'
import { desktop as zhTW } from '../../web/src/i18n/locales/zh-TW/desktop'
import type { Locale } from '../../web/src/i18n/types'

type Texts = Omit<typeof zhCN, 'instead'>
type Text = { [G in keyof Texts]: `${G}.${keyof Texts[G] & string}` }[keyof Texts]

const MESSAGES: Record<Locale, { [G in keyof Texts]: Record<keyof Texts[G], string> }> = {
  'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, ja, ko, th, vi, id, en, de, fr, it, es, pt, ru,
}

/** The language chosen in Liner or, until it has said so, the system's. */
function locale(): Locale {
  const { locale: chosen } = readConfig()
  if (isSupportedLocale(chosen)) return chosen
  for (const tag of app.getPreferredSystemLanguages()) {
    const found = normalizeLocale(tag)
    if (found) return found
  }
  return 'en'
}

/** What the main process says itself, in dialogs and menus. */
export function text(key: Text, params: Record<string, string> = {}): string {
  const [group, name] = key.split('.') as [keyof Texts, string]
  const template = (MESSAGES[locale()][group] as Record<string, string>)[name]
  return template.replace(/\{(\w+)\}/g, (all, k: string) => params[k] ?? all)
}
