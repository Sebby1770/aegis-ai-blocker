import { expect, it } from 'vitest'
import { compileImpact } from '../lib/impact'
import { defaultSettings } from '../lib/rules-storage'
import { chooseDesktopPreset } from './setup'
import { inspectSites, previewSiteFixes, siteSummary } from './site-inspection'

const draft = chooseDesktopPreset(defaultSettings(), 'focus')
const model = compileImpact(draft)
const status = {
  revision: 'a'.repeat(64),
  domains: ['openai.com', 'www.claude.ai', 'private.test'],
}
const names = ['api.openai.com', 'www.claude.ai', 'private.test', 'staff.example']
const report = {
  revision: status.revision,
  mappings: ['none', 'local', 'mixed', 'custom'] as (
    'none' | 'local' | 'mixed' | 'custom'
  )[],
}

it('explains the difference between an exact match, alias and inherited rule', () => {
  const [api, alias, custom, other] = inspectSites(names, model, status, report)
  expect(api).toMatchObject({
    actual: false,
    parent: 'openai.com',
    desktop: { blocked: false },
    browser: { blocked: true, rule: 'openai.com' },
    diverges: true,
    external: 'none',
    other: false,
  })
  expect(alias).toMatchObject({
    actual: true,
    desktop: { blocked: true, reason: 'Explicit www alias · claude.ai' },
    external: 'local',
    other: true,
  })
  expect(custom).toMatchObject({ actual: true, changed: true, external: 'mixed' })
  expect(other).toMatchObject({ actual: false, changed: false, external: 'custom' })
})

it('drops outside observations on a changed revision and avoids reassuring results when unavailable', () => {
  for (const current of [null, { ...status, unavailable: true }]) {
    const rows = inspectSites(names, model, current, report)
    expect(rows.every((row) => row.actual === null && row.external === undefined)).toBe(
      true,
    )
    expect(siteSummary(rows, false)).toMatchObject({
      installedBlocks: null,
      otherMappings: null,
      draftDifferences: null,
    })
  }
  for (const pending of [
    null,
    { ...report, revision: 'b'.repeat(64) },
    { ...report, mappings: [] },
  ]) {
    const rows = inspectSites(names, model, status, pending)
    expect(rows.every((row) => row.external === undefined)).toBe(true)
    expect(siteSummary(rows, false).otherMappings).toBeNull()
  }
})

it('only includes aggregate counts and the simulated flag in the export', () => {
  const summary = siteSummary(inspectSites(names, model, status, report), true)
  expect(summary).toMatchObject({
    simulated: true,
    compared: 4,
    installedBlocks: 2,
    otherMappings: 3,
    draftDifferences: 1,
    browserDifferences: 1,
  })
  expect(JSON.stringify(summary)).not.toMatch(
    /openai|claude|private|staff|revision|[a-f0-9]{64}|example/,
  )
})

it('stages a batch from selected draft rows without changing their checks or the original settings', () => {
  const settings = { ...draft, mustWork: ['work.example'], mustBlock: ['claude.ai'] }
  const previous = JSON.stringify(settings)
  const selection = inspectSites(
    ['chatgpt.com', 'project.example'],
    compileImpact(settings),
    status,
    null,
  )
  const plan = previewSiteFixes(settings, selection)
  expect(plan.ready).toBe(true)
  expect(plan.allows).toEqual(['chatgpt.com'])
  expect(plan.blocks).toEqual(['project.example'])
  expect(plan.changes.removed).toContain('www.chatgpt.com')
  expect(plan.changes.added).toEqual(['project.example', 'www.project.example'])
  expect(plan.next.mustBlock).toEqual(settings.mustBlock)
  expect(plan.next.mustWork).toEqual(settings.mustWork)
  expect(JSON.stringify(settings)).toBe(previous)
})

it('blocks proposals that conflict with checks and never silently fixes unrelated conflicts', () => {
  const settings = { ...draft, mustWork: ['www.project.example', 'claude.ai'] }
  const selection = inspectSites(
    ['project.example'],
    compileImpact(settings),
    status,
    null,
  )
  const plan = previewSiteFixes(settings, selection)
  expect(plan.ready).toBe(false)
  expect(plan.blocked.map((check) => check.host)).toEqual([
    'www.project.example',
    'claude.ai',
  ])
  expect(plan.next.allowDomains).toEqual([])
})

it('rejects unintended widening, existing exceptions, empty changes and excessive edits', () => {
  const settings = {
    ...draft,
    allowDomains: ['team.example'],
    blockDomains: ['private.example'],
  }
  const inspect = (host: string) =>
    inspectSites([host], compileImpact(settings), status, null)
  expect(() => previewSiteFixes(settings, [])).toThrow(/Select/)
  expect(() => previewSiteFixes(settings, inspect('www.chatgpt.com'))).toThrow(/parent/)
  expect(() => previewSiteFixes(settings, inspect('docs.team.example'))).toThrow(
    /existing/,
  )
  expect(() => previewSiteFixes(settings, inspect('private.example'))).toThrow(
    /existing/,
  )
  const max = {
    ...draft,
    blockDomains: Array.from({ length: 500 }, (_, i) => i + '.example'),
  }
  expect(() => previewSiteFixes(max, inspect('other.example'))).toThrow(/500/)
})
