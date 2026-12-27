import type { WeekDocument } from './week-file.js'
import type { RulesSettings } from '../src/lib/rules-storage'
export type SpaceDocument = {
  kind: 'aegis-space'
  version: 1
  name: string
  policy: {
    kind: 'aegis-policy'
    version: 1
    createdAt: string
    rulePackVersion: string
    settings: RulesSettings
  }
  week: WeekDocument | null
}
export const MAX_SPACE_BYTES: number
export function readSpaceFile(
  raw: string,
  pack: { version: string; policies: unknown[]; services: unknown[] },
): SpaceDocument
