import { canonicalHost, rulePack } from '../lib/blocklists'
import type { DesktopStatus } from './types'

// A fingerprint describes the readback from the helper, never the editable
// draft. Only the sorted exact hostnames enter the digest.
export async function desktopReceipt(status: DesktopStatus) {
  if (
    status.demo ||
    status.unavailable ||
    status.error ||
    !status.revision ||
    !/^[a-f0-9]{64}$/.test(status.revision) ||
    !Array.isArray(status.domains) ||
    status.domains.some((name) => canonicalHost(name) !== name) ||
    status.enabled !== Boolean(status.domains.length)
  ) {
    throw new Error('A verified desktop readback is required to save a receipt.')
  }
  const checkedAt = new Date().toISOString()
  const input = JSON.stringify([...new Set(status.domains)].sort())
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  const digest = Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
  return { target: 'desktop', kind: 'readback', digest, checkedAt, packVersion: rulePack.version }
}
