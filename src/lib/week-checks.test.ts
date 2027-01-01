import { describe, expect, it } from 'vitest'
import { defaultSettings } from './rules-storage'
import { createWeek } from './week'
import { checkWeek } from './week-checks'

const repeated = createWeek([
  { days: [1], start: '09:00', end: '13:00', policyId: 'focus' },
  { days: [5], start: '20:00', end: '04:00', policyId: 'focus' },
])

describe('weekly policy reuse', () => {
  it('shares one model across repeated windows but keeps individual conflict reports', () => {
    const [, morning, night] = checkWeek(repeated, {
      ...defaultSettings(),
      mustWork: ['api.openai.com'],
    })
    expect(morning.model).toBe(night.model)
    expect(morning.conflicts).toEqual(night.conflicts)
    expect(morning.conflicts[0].host).toBe('api.openai.com')
    morning.conflicts[0].host = 'edited.test'
    expect(night.conflicts[0].host).toBe('api.openai.com')
  })

  it('checks the actual preset when the base policy ID is stale', () => {
    const [base, morning] = checkWeek(repeated, {
      ...defaultSettings(),
      activePolicyId: 'focus',
      enabledCategories: {},
      mustBlock: ['chatgpt.com'],
    })
    expect(base.conflicts).toHaveLength(1)
    expect(morning.conflicts).toHaveLength(0)
    expect(morning.model.trace('chatgpt.com', 'browser').blocked).toBe(true)
  })
})
