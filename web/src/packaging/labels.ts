import { t as defaultT, type TranslateFn } from '../i18n'
import type { ArtworkPalette, ArtworkTheme, CaseType, DiscFormat, TrayStyle } from './types'

export type ThicknessPresetId = 'sleeve' | 'slim' | 'jcard' | 'digipak' | 'standard' | 'deluxe' | 'fatbox' | 'boxset'

export function getThemeLabel(theme: ArtworkTheme, translate: TranslateFn = defaultT): string {
  return translate(`packaging.themes.${theme}`)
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

export function getTrayStyleLabel(style: TrayStyle, translate: TranslateFn = defaultT): string {
  return translate(`packaging.trayStyles.${style}`)
}

export function getThicknessPresetLabel(id: string, translate: TranslateFn = defaultT): { label: string; hint: string } {
  const key = id as ThicknessPresetId
  return {
    label: translate(`packaging.thicknessPresets.${key}.label`),
    hint: translate(`packaging.thicknessPresets.${key}.hint`),
  }
}

export const TRAY_STYLES: readonly TrayStyle[] = ['auto', 'clear', 'dark', 'white', 'colored'] as const
