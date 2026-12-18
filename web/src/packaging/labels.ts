import { t as defaultT, type TranslateFn } from '../i18n'
import type { ArtworkPalette, ArtworkPattern, ArtworkScreen, ArtworkStyle, ArtworkTheme, CaseType, DiscFormat } from './types'

export type ThicknessPresetId = 'sleeve' | 'slim' | 'jcard' | 'digipak' | 'standard' | 'deluxe' | 'fatbox' | 'boxset'

export function getThemeLabel(theme: ArtworkTheme, translate: TranslateFn = defaultT): string {
  return translate(`packaging.themes.${theme}`)
}

export function getArtworkStyleLabel(style: ArtworkStyle, translate: TranslateFn = defaultT): string {
  return translate(`packaging.artworkStyles.${style}`)
}

export function getScreenLabel(screen: ArtworkScreen, translate: TranslateFn = defaultT): string {
  return translate(`packaging.screens.${screen}`)
}

export function getPaperLabel(pattern: ArtworkPattern, translate: TranslateFn = defaultT): string {
  return translate(`packaging.papers.${pattern}`)
}

export function getPaletteLabel(palette: ArtworkPalette, translate: TranslateFn = defaultT): string {
  return translate(`packaging.palettes.${palette}`)
}

export function getDiscFormatLabel(format: DiscFormat, translate: TranslateFn = defaultT): string {
  return translate(`packaging.discFormats.${format}`)
}

export function getCaseTypeLabel(caseType: CaseType, translate: TranslateFn = defaultT): { name: string; desc: string } {
  return {
    name: translate(`packaging.caseTypes.${caseType}.name`),
    desc: translate(`packaging.caseTypes.${caseType}.desc`),
  }
}

export function getThicknessPresetLabel(id: string, translate: TranslateFn = defaultT): { label: string; hint: string } {
  const key = id as ThicknessPresetId
  return {
    label: translate(`packaging.thicknessPresets.${key}.label`),
    hint: translate(`packaging.thicknessPresets.${key}.hint`),
  }
}
