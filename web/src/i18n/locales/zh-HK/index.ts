import type { TranslationSchema } from '../../types'
import { common } from './common'
import { desktop } from './desktop'
import { library } from './library'
import { lyrics } from './lyrics'
import { packaging } from './packaging'
import { player } from './player'
import { settings } from './settings'
import { stats } from './stats'
import { tags } from './tags'

export const zhHK = {
  common,
  library,
  player,
  packaging,
  lyrics,
  settings,
  stats,
  tags,
  desktop,
} satisfies TranslationSchema
