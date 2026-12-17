import { fingerprint } from './file-digest'
import { z } from 'zod'
import pack from '../../extension/rules/pack.json'
// Use the extension's own serializer and ordering, including the user's allow-list order.
// @ts-expect-error Native MV3 modules also run in the dashboard.
import { canonicalRules } from '../../extension/controller.js'
// @ts-expect-error Native MV3 module.
import { buildDnrRules, inspectPolicy } from '../../extension/enforce.js'
// @ts-expect-error Native MV3 module.
import { sanitizePack } from '../../extension/pack-validate.js'
// @ts-expect-error Native MV3 module.
import { importPolicy } from '../../extension/state.js'
import { desktopDomains } from '../desktop/desktop-rules'
import { rulePack } from './blocklists'
import { createPolicyBackup } from './policy-backup'
import type { RulesSettings } from './rules-storage'
import type { Destination } from './guided-setup'

export const MAX_RECEIPT_BYTES = 4096
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const shared = {
  checkedAt: z.iso.datetime(),
  packVersion: z.string().regex(/^\d{4}\.\d{2}\.\d{2}$/),
  digest: hash,
}
const receiptSchema = z.union([
  z.strictObject({
    ...shared,
    revision: z.int().positive(),
    kind: z.enum(['change', 'pass', 'session', 'undo', 'schedule', 'discard', 'release', 'import']),
    packDigest: hash,
  }),
  z.strictObject({ ...shared, target: z.literal('desktop'), kind: z.literal('readback') }),
])
export type Receipt = z.infer<typeof receiptSchema>

export function readReceipt(raw: string) {
  if (new TextEncoder().encode(raw).length > MAX_RECEIPT_BYTES)
    throw new Error('Choose a receipt up to 4 KB.')
  try {
    return receiptSchema.parse(JSON.parse(raw))
  } catch {
    throw new Error(
      'Choose a local Aegis receipt. A settings file or preview report cannot confirm rules.',
    )
  }
}

export async function expectedReceipt(settings: RulesSettings, target: Destination) {
  if (target === 'desktop') {
    return {
      digest: await fingerprint(JSON.stringify(desktopDomains(settings))),
      packVersion: rulePack.version,
    }
  }
  const validated = sanitizePack(pack)
  const state = importPolicy(createPolicyBackup(settings), validated)
  const { resolved } = inspectPolicy(validated, state)
  return {
    digest: await fingerprint(canonicalRules(buildDnrRules(resolved))),
    packDigest: await fingerprint(JSON.stringify(validated)),
    packVersion: validated.version as string,
  }
}

export function compareReceipt(
  receipt: Receipt,
  target: Destination,
  expected: Awaited<ReturnType<typeof expectedReceipt>>,
  now = Date.now(),
) {
  if (('target' in receipt ? 'desktop' : 'browser') !== target) return 'wrong-device'
  if (
    receipt.packVersion !== expected.packVersion ||
    ('packDigest' in receipt && receipt.packDigest !== expected.packDigest)
  )
    return 'different-pack'
  if (receipt.digest !== expected.digest) return 'different-rules'
  const age = now - Date.parse(receipt.checkedAt)
  if (age < 0) return 'future'
  if (age >= 10 * 60_000) return 'stale'
  return 'match'
}
