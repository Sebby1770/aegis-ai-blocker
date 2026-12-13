import { canonicalHost, rulePack } from '../lib/blocklists'
import type { DesktopStatus } from './types'

export const recoveryKey = 'aegis.desktop.recovery.v1'

export type Recovery = {
  revision: string
  previous: string[]
  count: number
  checkedAt: string
  pack: string
  demo: boolean
}

export function readReceipt(read: () => string | null): Recovery | null {
  try {
    const entry = JSON.parse(read() ?? 'null')
    if (
      !entry ||
      typeof entry.revision !== 'string' ||
      !/^[a-f0-9]{64}$/.test(entry.revision) ||
      !Array.isArray(entry.previous) ||
      entry.previous.length > 2000 ||
      !entry.previous.every(
        (host: unknown) =>
          typeof host === 'string' && canonicalHost(host) === host,
      ) ||
      !Number.isInteger(entry.count) ||
      entry.count < 0 ||
      entry.count > 2000 ||
      typeof entry.checkedAt !== 'string' ||
      !Number.isFinite(Date.parse(entry.checkedAt)) ||
      typeof entry.pack !== 'string' ||
      typeof entry.demo !== 'boolean'
    )
      return null
    return entry
  } catch {
    return null
  }
}

// A successful administrator prompt alone is insufficient. Keep the old
// snapshot until a status read proves the new list actually landed.
export function confirmedReceipt(
  before: DesktopStatus,
  expected: string[],
  after: DesktopStatus,
): Recovery | null {
  if (
    before.unavailable ||
    after.unavailable ||
    after.error ||
    !after.revision ||
    before.revision === after.revision ||
    before.demo !== after.demo ||
    after.enabled !== Boolean(expected.length) ||
    JSON.stringify(after.domains) !== JSON.stringify(expected)
  )
    return null
  return {
    revision: after.revision,
    previous: before.domains,
    count: after.domains.length,
    checkedAt: new Date().toISOString(),
    pack: rulePack.version,
    demo: Boolean(after.demo),
  }
}

export function canRestore(
  entry: Recovery | null,
  status: DesktopStatus | null,
) {
  return Boolean(
    entry &&
    status &&
    !status.unavailable &&
    entry.revision === status.revision &&
    entry.demo === Boolean(status.demo),
  )
}
