import { expect, it } from 'vitest'
import { desktopReceipt } from '../desktop/receipt'
import { desktopDomains } from '../desktop/desktop-rules'
import { compareReceipt, expectedReceipt, readReceipt } from './receipt'
import { defaultSettings } from './rules-storage'
import { presetDraft } from './guided-setup'

const settings = {
  ...presetDraft(defaultSettings(), 'focus'),
  blockDomains: ['test.example'],
  allowDomains: ['api.openai.com'],
}
const now = Date.parse('2026-12-15T02:00:00.000Z')
const browser = {
  kind: 'import',
  revision: 4,
  checkedAt: new Date(now).toISOString(),
  packVersion: '2026.06.11',
  packDigest: 'a'.repeat(64),
  digest: 'b'.repeat(64),
}

it('agrees with the desktop code on the digest of actual entries, independent of order', async () => {
  const expected = await expectedReceipt(settings, 'desktop')
  const recorded = await desktopReceipt({
    version: '2.5.0',
    platform: 'darwin',
    enabled: true,
    revision: 'a'.repeat(64),
    domains: desktopDomains(settings).reverse(),
  })
  const receipt = readReceipt(JSON.stringify(recorded))
  expect(compareReceipt(receipt, 'desktop', expected)).toBe('match')
  expect(compareReceipt(receipt, 'browser', expected)).toBe('wrong-device')
  expect(
    compareReceipt(
      receipt,
      'desktop',
      await expectedReceipt({ ...settings, blockDomains: [] }, 'desktop'),
    ),
  ).toBe('different-rules')
})
it('compares the emitted rules independently from the catalog and the age of a snapshot', async () => {
  const expected = await expectedReceipt(settings, 'browser')
  const receipt = readReceipt(JSON.stringify({ ...browser, ...expected }))
  expect(compareReceipt(receipt, 'browser', expected, now)).toBe('match')
  expect(compareReceipt(receipt, 'browser', expected, now - 1)).toBe('future')
  expect(compareReceipt(receipt, 'browser', expected, now + 599999)).toBe('match')
  expect(compareReceipt(receipt, 'browser', expected, now + 600000)).toBe('stale')
  expect(compareReceipt(receipt, 'browser', { ...expected, packDigest: '0'.repeat(64) }, now)).toBe(
    'different-pack',
  )
  expect(compareReceipt(receipt, 'browser', { ...expected, packVersion: '2000.01.01' }, now)).toBe(
    'different-pack',
  )
  expect(
    compareReceipt(
      receipt,
      'browser',
      await expectedReceipt({ ...settings, allowDomains: [] }, 'browser'),
      now,
    ),
  ).toBe('different-rules')
  expect(await expectedReceipt({ ...settings, mustWork: ['private.example'] }, 'browser')).toEqual(
    expected,
  )
})
it.each([
  { target: 'desktop' },
  { revision: 0 },
  { kind: 'preview' },
  { digest: '123' },
  { checkedAt: 'Monday' },
  { site: 'private.example' },
  { packDigest: null },
])('rejects a malformed receipt %o', (change) => {
  expect(() => readReceipt(JSON.stringify({ ...browser, ...change }))).toThrow(
    /local Aegis receipt/,
  )
})
it('compares focus session receipts against the actual effective rules', async () => {
  const normal = await expectedReceipt(settings, 'browser')
  const active = await expectedReceipt({ ...settings, blockDomains: ['session.example'] }, 'browser')
  const receipt = readReceipt(JSON.stringify({ ...browser, ...active, kind: 'session' }))
  expect(compareReceipt(receipt, 'browser', normal, now)).toBe('different-rules')
  expect(compareReceipt(receipt, 'browser', active, now)).toBe('match')
})

it('bounds UTF-8 input before parsing', () => {
  expect(() => readReceipt('é'.repeat(2050))).toThrow(/4 KB/)
})
