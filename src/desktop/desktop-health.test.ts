import { expect, it } from 'vitest'
import {
  compareSites,
  diagnosticReport,
  inspectInstallation,
  parseSites,
} from './desktop-health'
import { canRestore, confirmedReceipt, readReceipt } from './recovery'
import type { DesktopStatus } from './types'

const blank: DesktopStatus = {
  platform: 'win32',
  version: '2.6.0',
  enabled: false,
  domains: [],
  revision: '1'.repeat(64),
}
const applied = {
  ...blank,
  enabled: true,
  domains: ['api.example', 'chat.example'],
  revision: '2'.repeat(64),
}
const receipt = confirmedReceipt(blank, applied.domains, applied)!
const drift = {
  ...applied,
  domains: ['api.example', 'extra.example'],
  revision: '3'.repeat(64),
}

it('detects equal-count replacement across restart and offers an exact inverse diff', () => {
  const loaded = readReceipt(() => JSON.stringify(receipt))
  expect(inspectInstallation(drift, loaded)).toEqual({
    state: 'changed',
    repair: {
      added: ['chat.example'],
      removed: ['extra.example'],
      kept: ['api.example'],
    },
  })
  expect(canRestore(loaded, drift)).toBe(false)
  expect(canRestore(loaded, { ...drift, revision: applied.revision })).toBe(false)
})
it('ignores an unrelated file change for comparisons but preserves the undo guard', () => {
  const outside = { ...applied, revision: '4'.repeat(64) }
  expect(inspectInstallation(applied, receipt)).toEqual({ state: 'confirmed' })
  expect(inspectInstallation(outside, receipt)).toEqual({ state: 'fileChanged' })
  expect(canRestore(receipt, outside)).toBe(false)
})
it('keeps old readbacks usable without assigning an unproven cause to a revision change', () => {
  const old = readReceipt(() =>
    JSON.stringify({ ...receipt, installed: undefined }),
  )
  expect(canRestore(old, applied)).toBe(true)
  expect(inspectInstallation(drift, old)).toEqual({ state: 'legacy' })
  expect(inspectInstallation(applied, old)).toEqual({ state: 'confirmed' })
})
it('isolates demo, initial, unreadable and missing state', () => {
  expect(inspectInstallation(null, receipt)).toEqual({ state: 'unknown' })
  expect(inspectInstallation({ ...applied, unavailable: true }, receipt)).toEqual({
    state: 'unknown',
  })
  expect(inspectInstallation({ ...applied, demo: true }, receipt)).toEqual({
    state: 'initial',
  })
  expect(inspectInstallation(drift, null)).toEqual({ state: 'initial' })
})
it('handles an unexpected removal and changes after confirmed removal', () => {
  expect(inspectInstallation(blank, receipt).repair?.added).toEqual(applied.domains)
  const off = confirmedReceipt(applied, [], blank)
  expect(inspectInstallation(drift, off).repair?.removed).toEqual(drift.domains)
})
it('rejects malformed or inconsistent saved comparisons', () => {
  for (const installed of [
    null,
    ['chat.example'],
    ['chat.example', 'api.example'],
    ['chat.example', 'chat.example'],
    ['chat.example', 'https://example.test'],
    [null, 0],
  ]) {
    expect(readReceipt(() => JSON.stringify({ ...receipt, installed }))).toBeNull()
  }
  expect(
    confirmedReceipt(blank, applied.domains, { ...applied, revision: 'invalid' }),
  ).toBeNull()
})
it('accepts only complete valid batches, strips paths, normalizes IDNs and preserves aliases', () => {
  expect(
    parseSites(
      'WWW.example.test\n\nhttps://www.EXAMPLE.TEST/private?key=value\r\nexample.test\nBücher.test',
    ),
  ).toEqual(['www.example.test', 'example.test', 'xn--bcher-kva.test'])
  expect(() => parseSites('a.example\n\nhttps://name:secret@example.test')).toThrow(
    /line 3/,
  )
  expect(() =>
    parseSites(
      Array.from({ length: 101 }, (_, i) => 'host' + i + '.test').join('\n'),
    ),
  ).toThrow(/100/)
})
const goals = [
  { host: 'api.example', kind: 'mustWork' as const },
  { host: 'chat.example', kind: 'mustBlock' as const },
]
it('compares installed entries and draft independently and counts conflicts with repair', () => {
  const result = compareSites(
    goals,
    ['chat.example', 'extra.example'],
    drift.domains,
    new Set(['chat.example']),
    applied.domains,
  )
  expect(result.rows).toHaveLength(3)
  expect(result.installedConflicts).toBe(2)
  expect(result.draftConflicts).toBe(0)
  expect(result.differences).toBe(3)
  expect(result.repairConflicts).toBe(1)
})
it('preserves opposing goals, never converting missing readbacks to success', () => {
  const both = [...goals, { host: 'chat.example', kind: 'mustWork' as const }]
  const result = compareSites(both, [], null, new Set(['chat.example']))
  expect(result.rows).toHaveLength(3)
  expect(result.draftConflicts).toBe(1)
  expect(result.installedConflicts).toBeNull()
  expect(result.differences).toBeNull()
  expect(result.rows.every((row) => row.actual === null)).toBe(true)
  expect(compareSites(goals, [], [], new Set(), []).installedConflicts).toBe(1)
})
it('only exports aggregate status and totals, with explicit demo status', () => {
  const report = diagnosticReport(
    inspectInstallation(drift, receipt),
    compareSites(
      goals,
      parseSites('https://private.test/path'),
      drift.domains,
      new Set(),
    ),
    new Date(0),
    true,
  )
  expect(report).toMatchObject({
    simulated: true,
    missingRules: 1,
    unexpectedRules: 1,
    installedConflicts: 2,
    checks: 2,
    comparisons: 3,
  })
  expect(JSON.stringify(report)).not.toMatch(
    /example|private|revision|fingerprint|win32|https|test|[0-9a-f]{64}/,
  )
})
