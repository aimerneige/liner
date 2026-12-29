import { describe, expect, it } from 'vitest'

// The browser's own widgets have Liner counterparts (AGENTS.md); this keeps them out.
const sources = import.meta.glob(['../**/*.tsx', '../**/*.ts', '!../**/*.test.*'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const banned: [RegExp, string][] = [
  [/<select[\s>]/, 'components/Select'],
  [/<datalist[\s>]|<input[^>]*\slist=/, 'components/Combobox'],
  [/type=["']color["']/, 'components/ColorPicker'],
  [/<details[\s>]/, 'components/Disclosure'],
  [/type=["']range["']/, 'components/Range'],
  [/type=["'](date|datetime-local|month|week|time)["']/, 'a Liner field'],
  [/(?<![\w.$])(?:window\.)?(alert|confirm|prompt)\(|window\.(alert|confirm|prompt)\b/, 'components/ConfirmDialog or store/toast'],
  [/<(progress|meter)[\s>]|<(audio|video)[^>]*\scontrols[\s>/=]/, 'a Liner component'],
]
// the drawn players have sliders of their own, styled with their machine
const ownRange = ['../components/Range.tsx', '../components/PlayerBar.tsx', '../lumina/components/Panels.tsx', '../lumina/components/Controls.tsx', '../lumina/styles/CD.tsx', '../lumina/styles/Tape.tsx', '../lumina/styles/Vinyl.tsx', '../lumina/styles/KTV.tsx']

describe('no native widgets', () => {
  it('reads the sources', () => expect(Object.keys(sources).length).toBeGreaterThan(100))
  for (const [pattern, instead] of banned) {
    it(`uses ${instead}`, () => {
      const hits = Object.entries(sources)
        .filter(([path, text]) => pattern.test(text.replace(/^\s*(\/\/|\/?\*).*$/gm, '')) && !(instead === 'components/Range' && ownRange.includes(path)))
        .map(([path]) => path)
      expect(hits).toEqual([])
    })
  }
})
