import type { TranslationSchema } from '../../types'
import { common } from './common'
import { library } from './library'
import { lyrics } from './lyrics'
import { packaging } from './packaging'
import { player } from './player'
import { settings } from './settings'
import { stats } from './stats'

export const zhHK = {
  common,
  library,
  player,
  packaging,
  lyrics,
  settings,
  stats,
} satisfies TranslationSchema
