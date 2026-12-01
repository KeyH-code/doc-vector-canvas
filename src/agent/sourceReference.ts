import type { SceneAddress } from '../core/sceneGraph'
import type { WorldBounds } from '../editor/viewport'

export const maxAgentSourceLength = 4000

export type SourceReference = Readonly<{
  address: SceneAddress
  number: number
  text: string
  bounds?: WorldBounds
}>
