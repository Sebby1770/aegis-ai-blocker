import { expect, it, vi } from 'vitest'
import { rulePack } from './blocklists'
import {
  devicePlan,
  deviceReport,
  evaluate,
  fingerprints,
  loadReceipts,
  receiptLimit,
} from './device-checks'
import { MAX_RECEIPT_BYTES } from './receipt'
import { defaultSettings } from './rules-storage'

const now = Date.parse('2026-12-17T01:02:03.000Z')
const time = (ms = 0) => new Date(now + ms).toISOString()
const settings = {
  ...defaultSettings(),
  blockDomains: ['internal.example'],
  mustBlock: ['api.internal.example'],
}
const browser = {
  checkedAt: time(),
  revision: 987654321,
  kind: 'pass',
  digest: 'a'.repeat(64),
  packDigest: 'b'.repeat(64),
  packVersion: rulePack.version,
}
const desktop = {
  target: 'desktop',
  kind: 'readback',
  checkedAt: time(-1000),
  digest: 'c'.repeat(64),
  packVersion: rulePack.version,
}
function file(value: unknown) {
  const text = JSON.stringify(value)
  return {
    name: 'private-team-member.json',
    size: new TextEncoder().encode(text).length,
    text: async () => text,
  }
}

it('keeps valid receipts from a mixed batch, orders by observation time and drops file metadata', async () => {
  const read = vi.fn(async () => JSON.stringify(browser))
  const result = await loadReceipts(
    [],
    [
      file(desktop),
      file({ ...browser, url: 'private.example' }),
      { size: MAX_RECEIPT_BYTES + 1, text: read },
      {
        size: 10,
        text: async () => {
          throw new Error('private filename')
        },
      },
      file(browser),
      file(Object.fromEntries(Object.entries(browser).reverse())),
    ],
    now,
  )
  expect(read).not.toHaveBeenCalled()
  expect(result).toMatchObject({ added: 2, invalid: 3, duplicates: 1, overflow: 0 })
  expect(result.records.map((item) => item.target)).toEqual(['browser', 'desktop'])
  expect(result.records.map((item) => item.received)).toEqual([now, now])
  expect(JSON.stringify(result)).not.toContain('private')
})

it('rejects empty and oversized batches, and preserves the existing collection at capacity', async () => {
  const files = Array.from({ length: 12 }, (_, i) => file({ ...browser, revision: i + 1 }))
  expect(receiptLimit).toBe(12)
  await expect(loadReceipts([], [])).rejects.toThrow(/12/)
  await expect(loadReceipts([], [...files, file(desktop)])).rejects.toThrow(/12/)
  const { records } = await loadReceipts([], files, now)
  const before = structuredClone(records)
  const next = await loadReceipts(records, [files[0]!, file(desktop), file({})], now + 1)
  expect(next).toEqual({ records: before, added: 0, invalid: 1, duplicates: 1, overflow: 1 })
  expect(records).toEqual(before)
})

it('never upgrades a future-dated receipt after time advances or the same file is reloaded', async () => {
  const future = file({ ...browser, checkedAt: time(1) })
  const { records } = await loadReceipts([], [future], now)
  const later = await loadReceipts(records, [future], now + 1000)
  expect(later.duplicates).toBe(1)
  expect(evaluate(later.records[0]!, { browser }, now + 1000)).toBe('future')
  expect(evaluate(later.records[0]!, {}, now + 600000)).toBe('future')
})

it('rechecks freshness and fingerprints independently for each device', async () => {
  const expected = await fingerprints(settings)
  const { records } = await loadReceipts(
    [],
    [file({ ...browser, ...expected.browser }), file({ ...desktop, ...expected.desktop })],
    now,
  )
  const first = records[0]!,
    second = records[1]!
  expect(evaluate(first, expected, now - 1)).toBe('future')
  expect(evaluate(first, expected, now + 599999)).toBe('match')
  expect(evaluate(first, expected, now + 600000)).toBe('stale')
  expect(evaluate(second, expected, now + 599999)).toBe('stale')
  expect(evaluate(second, expected, now)).toBe('match')
  const changed = await fingerprints({ ...settings, blockDomains: [] })
  expect(records.map((item) => evaluate(item, changed, now))).toEqual([
    'different-rules',
    'different-rules',
  ])
  expect(
    evaluate(first, { browser: { ...expected.browser!, packVersion: '2000.01.01' } }, now),
  ).toBe('different-pack')
})

it('retains desktop results when a list exceeds the browser limit and counts desktop aliases', async () => {
  const names = Array.from({ length: 501 }, (_, i) => 'team' + i + '.example')
  const large = { ...defaultSettings(), mustWork: names }
  expect(devicePlan({ ...large, mustWork: names.slice(1) })[0]!.ready).toBe(true)
  const plans = devicePlan(large)
  expect(plans[0]).toMatchObject({
    target: 'browser',
    ready: false,
    problem: expect.stringMatching(/500/),
  })
  expect(plans[1]).toMatchObject({ target: 'desktop', ready: true })
  const expected = await fingerprints(large)
  const { records } = await loadReceipts(
    [],
    [file(browser), file({ ...desktop, ...expected.desktop })],
    now,
  )
  expect(records.map((item) => evaluate(item, expected, now))).toEqual(['unavailable', 'match'])
  const oversized = devicePlan({
    ...defaultSettings(),
    blockDomains: Array.from({ length: 1001 }, (_, i) => 'block' + i + '.example'),
  })
  expect(oversized[1]).toMatchObject({ ready: false, problem: expect.stringMatching(/2,000/) })
  expect(oversized[1]!.count).toBeGreaterThan(2000)
})

it('exports only aggregate checks and outcomes even when receipts and rules contain private values', async () => {
  const { records } = await loadReceipts([], [file(browser), file(desktop)], now)
  const report = deviceReport(records, { browser, desktop }, settings, now)
  const [extension, app] = devicePlan(settings)
  expect(report).toEqual({
    kind: 'aegis-device-review',
    version: 1,
    catalog: rulePack.version,
    evidence: expect.stringMatching(/unsigned/i),
    apps: [
      {
        target: 'browser',
        entries: extension!.count,
        siteChecks: 1,
        conflicts: 0,
        transferReady: true,
        observations: [{ outcome: 'match' }],
      },
      {
        target: 'desktop',
        entries: app!.count,
        siteChecks: 1,
        conflicts: 1,
        transferReady: false,
        observations: [{ outcome: 'match' }],
      },
    ],
  })
  for (const value of [
    'internal.example',
    'private-team-member',
    String(browser.revision),
    String(now),
    browser.checkedAt,
    desktop.checkedAt,
    browser.digest,
    browser.packDigest,
    desktop.digest,
  ]) {
    expect(JSON.stringify(report)).not.toContain(value)
  }
})
