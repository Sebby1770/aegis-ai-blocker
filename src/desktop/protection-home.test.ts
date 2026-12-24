import { expect, it, describe } from 'vitest'
import { defaultSettings } from '../lib/rules-storage'
import { nextStep, suggestedDraft } from './protection-home'

const active = {
  installation: { state: 'confirmed' as const },
  enabled: true,
  canRepair: false,
  canFix: false,
  pending: false,
  entries: 500,
  conflicts: 0,
  installedConflicts: 0,
  checks: 4,
}

describe('desktop home guidance', () => {
  it('prioritizes unavailable or changed files over applying drafts', () => {
    const pending = { ...active, pending: true }
    const changed = {
      ...pending,
      installation: {
        state: 'changed' as const,
        repair: { added: ['a.test'], removed: [], kept: [] },
      },
    }
    expect(nextStep({ ...pending, installation: { state: 'unknown' } }).action).toBe(
      'check',
    )
    expect(nextStep(changed).action).toBe('diagnostics')
    expect(nextStep({ ...changed, canRepair: true }).action).toBe('repair')
    expect(nextStep({ ...active, installation: { state: 'fileChanged' } }).action).toBe(
      'diagnostics',
    )
    expect(nextStep({ ...active, installation: { state: 'legacy' } }).action).toBe(
      'diagnostics',
    )
  })

  it('guides a first install, distinguishes pending changes and routes a verified setup to inspection', () => {
    const off = { ...active, pending: true, enabled: false }
    expect(nextStep({ ...off, checks: 0 }).action).toBe('guide')
    expect(nextStep(off)).toMatchObject({ action: 'apply', label: 'Turn protection on' })
    expect(nextStep({ ...active, pending: true }).label).toBe('Apply changes')
    expect(nextStep(active).action).toBe('inspect')
    expect(
      nextStep({ ...active, pending: true, installedConflicts: 3 }).description,
    ).toContain('3 site conflicts')
  })

  it('directs ineligible drafts to fixes instead of applying', () => {
    for (const entries of [0, 2001])
      expect(nextStep({ ...active, entries }).action).toBe('customize')
    expect(nextStep({ ...active, conflicts: 1 }).action).toBe('checks')
    expect(nextStep({ ...active, conflicts: 1, canFix: true }).action).toBe('fix')
  })

  it('offers only complete, scoped fixes that respect opposing goals, aliases and existing exceptions', () => {
    const base = defaultSettings()
    const checks = { mustWork: ['chatgpt.com'], mustBlock: ['school.example'] }
    expect(suggestedDraft({ ...base, ...checks })).toMatchObject({
      ...checks,
      allowDomains: ['chatgpt.com'],
      blockDomains: ['school.example'],
    })
    expect(suggestedDraft(base)).toBeNull()
    expect(
      suggestedDraft({ ...base, ...checks, allowDomains: ['school.example'] }),
    ).toBeNull()
    expect(suggestedDraft({ ...base, ...checks, mustBlock: ['chatgpt.com'] })).toBeNull()
    expect(
      suggestedDraft({ ...base, ...checks, mustBlock: ['www.chatgpt.com'] }),
    ).toBeNull()
    expect(suggestedDraft({ ...base, mustWork: ['www.chatgpt.com'] })).toBeNull()
  })
})
