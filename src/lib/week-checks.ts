import type { Week } from '../../extension/schedule.js'
import { policyTitle } from './week'
import { presetDraft } from './guided-setup'
import { compileImpact } from './impact'
import { matchPolicyId } from './policies'
import type { RulesSettings } from './rules-storage'

function inspect(settings: RulesSettings) {
  const model = compileImpact(settings)
  const conflicts = model.check('browser').filter((c) => c.verdict !== 'pass')
  return { model, conflicts }
}

export function checkWeek(plan: Week, base: RulesSettings) {
  const entries = new Map<string, ReturnType<typeof inspect>>()
  return [null, ...plan.windows].map((period, index) => {
    // A saved ID can be stale after a manual category edit. Only share the
    // normal model with a preset if its actual switches still match.
    const id = period?.policyId ?? matchPolicyId(base)
    let entry = entries.get(id)
    if (!entry) {
      entry = inspect(period ? presetDraft(base, id) : base)
      entries.set(id, entry)
    }
    return {
      period,
      model: entry.model,
      conflicts: entry.conflicts.map((c) => ({ ...c })),
      title: period ? policyTitle(id) : 'Normal hours',
      index: index - 1,
    }
  })
}
