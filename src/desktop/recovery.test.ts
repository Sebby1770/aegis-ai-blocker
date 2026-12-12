import { expect, it } from 'vitest'
import { canRestore, confirmedReceipt, readReceipt } from './recovery'
import type { DesktopStatus } from './types'

const before: DesktopStatus = {
  domains: ['a.test'],
  enabled: true,
  platform: 'darwin',
  version: 'test',
  revision: '1'.repeat(64),
}
const after: DesktopStatus = {
  ...before,
  enabled: false,
  domains: [],
  revision: '2'.repeat(64),
}

it('allows undo only for a receipt matching the current, confirmed local revision', () => {
  const receipt = confirmedReceipt(before, [], after)!
  expect(receipt.previous).toEqual(before.domains)
  expect(readReceipt(() => JSON.stringify(receipt))).toEqual(receipt)
  expect(canRestore(receipt, after)).toBe(true)
  expect(canRestore(receipt, { ...after, demo: true })).toBe(false)
  expect(canRestore(receipt, { ...after, unavailable: true })).toBe(false)
  expect(canRestore(receipt, before)).toBe(false)
})

it('never records stale, cancelled, unconfirmed or malformed changes as successful', () => {
  expect(confirmedReceipt(before, ['b.test'], after)).toBeNull()
  expect(confirmedReceipt(before, before.domains, before)).toBeNull()
  expect(
    confirmedReceipt(before, [], { ...after, error: 'cancelled' }),
  ).toBeNull()
  expect(
    confirmedReceipt(before, [], { ...after, unavailable: true }),
  ).toBeNull()
  const receipt = confirmedReceipt(before, [], after)
  for (const previous of [
    ['https://a.test'],
    [null],
    Array(2001).fill('test.test'),
    ['a.test\n'],
  ])
    expect(
      readReceipt(() => JSON.stringify({ ...receipt, previous })),
    ).toBeNull()
  expect(
    readReceipt(() => {
      throw Error('blocked')
    }),
  ).toBeNull()
})
