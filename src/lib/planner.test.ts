import { expect, it } from 'vitest'
import { comparePolicies, comparisonReport, rankPlans, withExample, examples } from './planner'
import { defaultSettings } from './rules-storage'
import { catalog, compileImpact } from './impact'
import { presetDraft } from './guided-setup'
import { createPolicyBackup, parsePolicyBackup } from './policy-backup'
import { policies } from './policies'

const empty = { mustWork: '', mustBlock: '' }
const base = defaultSettings()
const focus = presetDraft(base, 'focus')
it('evaluates every preset and the custom draft, preserving existing rules and checks', () => {
  const saved = {
    ...base,
    allowDomains: ['private.example'],
    blockDomains: ['never.example'],
    mustBlock: ['never.example'],
  }
  const plans = comparePolicies(saved, withExample(empty, examples[0]!))
  expect(plans).toHaveLength(policies.length + 1)
  expect(comparePolicies(focus, withExample(empty, examples[0]!))).toHaveLength(policies.length)
  for (const p of plans) {
    expect(p.ready).toBe(true)
    expect(p.rows).toHaveLength(5)
    expect(p.settings.allowDomains[0]).toBe('private.example')
    expect(p.settings.blockDomains[0]).toBe('never.example')
    const model = compileImpact(parsePolicyBackup(createPolicyBackup(p.settings)).settings)
    for (const target of ['desktop', 'browser'] as const) {
      expect(model.check(target).every((c) => c.verdict === 'pass')).toBe(true)
    }
    expect(p.coverage).toBe(
      catalog.filter(
        ({ host }) => model.trace(host, 'desktop').blocked && model.trace(host, 'browser').blocked,
      ).length,
    )
  }
  expect(saved.allowDomains).toEqual(['private.example'])
})
it('combines the browser exception and an explicit desktop block in one approval', () => {
  const result = comparePolicies(focus, {
    mustWork: 'api.openai.com',
    mustBlock: 'sub.openai.com',
  })[0]!
  expect(result.allow).toEqual(['api.openai.com'])
  expect(result.block).toEqual(['sub.openai.com'])
  expect(result.initialConflicts).toBe(2)
  expect(result.ready).toBe(true)
})
it('respects priority, ranks ready candidates first and gives current presets the tie', () => {
  const inputs = comparePolicies(focus, withExample(empty, examples[0]!))
  const few = rankPlans(inputs, 'exceptions')[0]!
  const wide = rankPlans(inputs, 'coverage')[0]!
  expect(few.id).toBe('focus')
  expect(few.changes).toBeLessThan(wide.changes)
  expect(wide.coverage).toBeGreaterThan(few.coverage)
  expect(inputs[0]!.id).toBe('focus')
})
it('never proposes an incomplete fix or overrides an existing exception', () => {
  for (const plan of comparePolicies(
    { ...focus, allowDomains: ['tools.example'] },
    { mustWork: 'api.openai.com', mustBlock: 'chat.tools.example' },
  )) {
    expect(plan.ready).toBe(false)
    expect(plan.allow).toHaveLength(0)
    expect(plan.block).toHaveLength(0)
    expect(plan.settings.allowDomains).toEqual(['tools.example'])
  }
})
it('shows blocked transfers when proposed changes take a list above the limit', () => {
  const names = Array.from({ length: 500 }, (_, i) => 'a' + i + '.example')
  const plan = comparePolicies(
    { ...focus, allowDomains: names },
    { ...empty, mustWork: 'api.openai.com' },
  )[0]!
  expect(plan.ready).toBe(false)
  expect(plan.problems[0]).toMatch(/500/)
})
it('rejects empty, over-limit and contradictory checks before ranking', () => {
  expect(() => comparePolicies(base, empty)).toThrow(/at least one/)
  expect(() =>
    comparePolicies(base, { mustWork: 'https://docs.example/a', mustBlock: 'docs.example' }),
  ).toThrow(/opposing/)
  expect(() =>
    comparePolicies(
      { ...base, mustWork: Array.from({ length: 501 }, (_, i) => 'a' + i + '.example') },
      empty,
    ),
  ).toThrow(/500/)
})
it('keeps names and traces out of the comparison report and pasted paths out of the draft', () => {
  const plans = comparePolicies(focus, {
    mustWork: 'https://private.example/a?token=secret',
    mustBlock: 'chatgpt.com',
  })
  expect(JSON.stringify(plans)).not.toMatch(/token=|secret/)
  expect(JSON.stringify(comparisonReport(plans, 'coverage'))).not.toMatch(
    /private|chatgpt|example|openai|mustWork|mustBlock|Domains/,
  )
})

it('uses one parent allow when a child would otherwise exceed the browser limit', () => {
  const names = Array.from({ length: 499 }, (_, i) => 'a' + i + '.example')
  const plan = comparePolicies(
    { ...focus, allowDomains: names },
    { ...empty, mustWork: 'api.openai.com\nopenai.com' },
  )[0]!
  expect(plan.ready).toBe(true)
  expect(plan.allow).toEqual(['openai.com'])
  expect(plan.settings.allowDomains).toHaveLength(500)
})
