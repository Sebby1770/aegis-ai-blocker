import { describe, expect, it } from 'vitest'
import { compileImpact } from '../lib/impact'
import { defaultSettings } from '../lib/rules-storage'
import { desktopDomains, desktopPolicyId } from './desktop-rules'
import { chooseDesktopPreset, desktopPolicies, matchingServices, planDesktopSetup } from './setup'

const initial = defaultSettings()
const empty = { mustWork: '', mustBlock: '' }
const names = (count: number) => Array.from({ length: count }, (_, i) => 'site' + i + '.example')

describe('desktop guided setup', () => {
  it('uses the same presets as the quick picker without losing local settings', () => {
    const saved = {
      ...initial,
      exportFormat: 'hosts' as const,
      allowDomains: ['first.example'],
      blockDomains: ['last.example'],
      mustWork: ['first.example'],
      mustBlock: ['last.example'],
    }
    for (const { id } of desktopPolicies) {
      const plan = planDesktopSetup(saved, id, empty)
      expect(desktopPolicyId(plan.original.settings)).toBe(id)
      expect(plan.original.settings).toEqual(chooseDesktopPreset(saved, id))
      expect(plan.original.settings).toMatchObject({
        exportFormat: 'hosts',
        allowDomains: saved.allowDomains,
        blockDomains: saved.blockDomains,
        mustWork: saved.mustWork,
        mustBlock: saved.mustBlock,
      })
      expect(plan.original.ready).toBe(true)
      expect(plan.proposed).toBeNull()
    }
    const custom = { ...saved, enabledCategories: { ...saved.enabledCategories, chat: false } }
    expect(planDesktopSetup(custom, 'custom', empty).original.changed).toBe(false)
  })
  it('de-duplicates addresses after normalization and keeps exact aliases distinct', () => {
    const plan = planDesktopSetup({ ...initial, mustWork: ['api.openai.com'] }, 'focus', {
      mustWork: 'https://API.OPENAI.COM/path?private=value\napi.openai.com\nwww.api.openai.com',
      mustBlock: 'chatgpt.com',
    })
    expect(plan.addedChecks).toBe(2)
    expect(plan.original.settings.mustWork).toEqual(['api.openai.com', 'www.api.openai.com'])
    expect(JSON.stringify(plan)).not.toMatch(/private|path\?/)
    expect(plan.original.ready).toBe(true)
    expect(compileImpact(plan.original.settings).check('browser')[0]?.verdict).toBe('conflict')
  })
  it('resolves a batch only with separate review, including each affected alias', () => {
    const base = chooseDesktopPreset(initial, 'focus')
    const plan = planDesktopSetup(base, 'focus', {
      mustWork: 'chatgpt.com',
      mustBlock: 'new.example',
    })
    expect(plan.original.conflicts).toHaveLength(2)
    expect(plan.original.ready).toBe(false)
    expect(plan.original.entries).toEqual(desktopDomains(base))
    expect(plan.allows).toEqual(['chatgpt.com'])
    expect(plan.blocks).toEqual(['new.example'])
    expect(plan.proposed?.ready).toBe(true)
    expect(plan.proposed?.changes.added).toEqual(['new.example', 'www.new.example'])
    expect(plan.proposed?.changes.removed).toEqual(['chatgpt.com', 'www.chatgpt.com'])
    expect(base.allowDomains).toHaveLength(0)
    expect(base.blockDomains).toHaveLength(0)
  })
  it('never suggests widening a www alias or removing an existing child or parent exception', () => {
    const saved = { ...initial, allowDomains: ['work.example'], blockDomains: ['docs.openai.com'] }
    for (const lines of [
      { ...empty, mustWork: 'www.chatgpt.com' },
      { ...empty, mustWork: 'openai.com' },
      { mustWork: 'chatgpt.com', mustBlock: 'www.chatgpt.com' },
      { mustWork: 'chatgpt.com', mustBlock: 'nested.work.example' },
    ]) {
      const plan = planDesktopSetup(saved, 'focus', lines)
      expect(plan.original.ready).toBe(false)
      expect(plan.proposed).toBeNull()
      expect(plan.allows).toEqual([])
      expect(plan.blocks).toEqual([])
    }
  })
  it('rejects malformed or contradictory names, including conflicts with saved checks', () => {
    expect(() =>
      planDesktopSetup(initial, 'focus', { ...empty, mustWork: 'ok.example\ninvalid' }),
    ).toThrow(/line 2/)
    expect(() =>
      planDesktopSetup({ ...initial, mustBlock: ['kept.example'] }, 'focus', {
        ...empty,
        mustWork: 'kept.example',
      }),
    ).toThrow(/Policy checks/)
    expect(() =>
      planDesktopSetup(initial, 'focus', { ...empty, mustBlock: ' '.repeat(210001) }),
    ).toThrow(/Shorten/)
  })
  it('preserves previously imported larger lists while blocking additions over local limits', () => {
    const checks = names(99)
    expect(
      planDesktopSetup({ ...initial, mustWork: checks }, 'focus', {
        ...empty,
        mustBlock: 'chatgpt.com',
      }).original.ready,
    ).toBe(true)
    expect(() =>
      planDesktopSetup({ ...initial, mustWork: checks }, 'focus', {
        ...empty,
        mustBlock: 'chatgpt.com\nclaude.ai',
      }),
    ).toThrow(/100/)
    const saved = { ...initial, mustWork: names(101), allowDomains: names(500) }
    expect(planDesktopSetup(saved, 'focus', empty).original.checks).toHaveLength(101)
    expect(() => planDesktopSetup(saved, 'focus', { ...empty, mustWork: 'extra.example' })).toThrow(
      /100/,
    )
    const over = planDesktopSetup({ ...initial, allowDomains: names(500) }, 'focus', {
      ...empty,
      mustWork: 'chatgpt.com',
    })
    expect(over.proposed?.problem).toMatch(/500/)
    expect(over.proposed?.ready).toBe(false)
    const huge = planDesktopSetup({ ...initial, blockDomains: names(1000) }, 'standard', empty)
    expect(huge.original.problem).toMatch(/2,000/)
    expect(huge.original.ready).toBe(false)
  })
  it('searches the local catalog by both service and hostname', () => {
    expect(matchingServices(' CHATGPT ').map((s) => s.name)).toContain('OpenAI ChatGPT')
    expect(matchingServices('anthropic.com')[0]?.domains).toContain('claude.ai')
    expect(matchingServices('unlisted.example')).toEqual([])
  })
})
