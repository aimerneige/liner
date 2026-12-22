import { app } from 'electron'
import { normalizeLocale } from '../../web/src/i18n/locale'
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

type Text = keyof (typeof zhCN)['start']

const MESSAGES: Record<Locale, { start: Record<Text, string> }> = {
  'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, ja, ko, th, vi, id, en, de, fr, it, es, pt, ru,
}

/** The main process speaks only when the web client cannot: in the system's language. */
export function text(key: Text): string {
  for (const tag of app.getPreferredSystemLanguages()) {
    const locale = normalizeLocale(tag)
    if (locale) return MESSAGES[locale].start[key]
  }
  return MESSAGES.en.start[key]
}
