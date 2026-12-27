import { readSpaceFile } from '../../extension/space-file.js'
import type { Week } from '../../extension/schedule.js'
import { weekDocument } from '../../extension/week-file.js'
import { rulePack } from './blocklists'
import { createPolicyBackup } from './policy-backup'
import type { RulesSettings } from './rules-storage'
import { matchPolicyId } from './policies'
export { MAX_SPACE_BYTES } from '../../extension/space-file.js'

// The extension stores one service list. Web and desktop group it by category.
// Validation only needs the set of category IDs and the preset definitions.
const filePack = {
  version: rulePack.version,
  policies: rulePack.policies,
  services: rulePack.categories.map(({ id }) => ({ category: id })),
}

export type Space = { name: string; settings: RulesSettings; plan: Week }

export function parseSpace(raw: string): Space {
  const doc = readSpaceFile(raw, filePack)
  const settings = doc.policy.settings
  return {
    name: doc.name,
    settings: { ...settings, activePolicyId: matchPolicyId(settings) },
    plan: { version: 2, windows: doc.week?.windows ?? [] },
  }
}

export function writeSpace(
  name: string,
  settings: RulesSettings,
  plan: Week,
  now = new Date(),
): string {
  const raw = JSON.stringify({
    kind: 'aegis-space',
    version: 1,
    name: name.trim(),
    policy: JSON.parse(createPolicyBackup(settings, now)),
    week: plan.windows.length ? weekDocument(plan, rulePack) : null,
  })
  readSpaceFile(raw, filePack)
  return raw
}
