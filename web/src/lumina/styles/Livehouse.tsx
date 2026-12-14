import type { StyleProps } from './common'
import { Concert } from './Live'

export default function Livehouse(props: StyleProps) {
  return <Concert {...props} venue="livehouse" />
}
