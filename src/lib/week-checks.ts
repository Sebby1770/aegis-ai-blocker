import type { Week } from '../../extension/schedule.js'
import { policyTitle } from './week'
import { presetDraft } from './guided-setup'
import { compileImpact } from './impact'
import type { RulesSettings } from './rules-storage'

export function checkWeek(plan: Week, base: RulesSettings) {
  const entries = new Map<string, ReturnType<typeof compileImpact>>()
  return [null, ...plan.windows].map((period, index) => {
    const id = period?.policyId ?? base.activePolicyId
    let model = entries.get(id)
    if (!model) {
      model = compileImpact(period ? presetDraft(base, id) : base)
      entries.set(id, model)
    }
    const conflicts = model.check('browser').filter((c) => c.verdict !== 'pass')
    return {
      period,
      model,
      conflicts,
      title: period ? policyTitle(id) : 'Normal hours',
      index: index - 1,
    }
  })
}
