import type { TranslationSchema } from '../../types'
import { common } from './common'
import { library } from './library'
import { lyrics } from './lyrics'
import { packaging } from './packaging'
import { player } from './player'

export const en = {
  common,
  library,
  player,
  packaging,
  lyrics,
} satisfies TranslationSchema
