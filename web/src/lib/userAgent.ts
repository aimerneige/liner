export interface Device {
  /** "Chrome · Windows"; empty when neither is recognised */
  name: string
  mobile: boolean
}

type Rule = readonly [RegExp, string]

// Browsers also claim to be the ones they descend from: the special ones first.
const BROWSERS: readonly Rule[] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|OPT\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Vivaldi\//, 'Vivaldi'],
  [/YaBrowser\//, 'Yandex'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\/|Chromium\//, 'Chrome'],
  [/Version\/.*Safari\//, 'Safari'],
]
const SYSTEMS: readonly Rule[] = [
  [/iPhone|iPod/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'ChromeOS'],
  [/Macintosh|Mac OS X/, 'macOS'],
  [/Linux|X11/, 'Linux'],
]

const find = (rules: readonly Rule[], ua: string) => rules.find(([re]) => re.test(ua))?.[1]

/** Names the browser and system, enough to tell one's own devices apart. */
export function describeUserAgent(ua: string): Device {
  return {
    name: [find(BROWSERS, ua), find(SYSTEMS, ua)].filter(Boolean).join(' · '),
    mobile: /iPhone|iPod|iPad|Android|Mobile/.test(ua),
  }
}
