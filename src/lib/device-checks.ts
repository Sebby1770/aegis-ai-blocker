import { rulePack } from './blocklists'
import {
  compareReceipt,
  expectedReceipt,
  MAX_RECEIPT_BYTES,
  readReceipt,
  type Receipt,
} from './receipt'
import { compileImpact } from './impact'
import { transferProblem, type Destination } from './guided-setup'
import type { RulesSettings } from './rules-storage'

export const receiptLimit = 12
export const apps = ['browser', 'desktop'] as const
export const appLabel = { browser: 'Browser extension', desktop: 'Desktop app' }
export type RecordItem = { receipt: Receipt; received: number; key: string; target: Destination }
export type Expected = Partial<Record<Destination, Awaited<ReturnType<typeof expectedReceipt>>>>
export type Result = ReturnType<typeof compareReceipt> | 'unavailable'
type InputFile = Pick<File, 'size' | 'text'>

export async function loadReceipts(current: RecordItem[], files: InputFile[], now = Date.now()) {
  if (!files.length || files.length > receiptLimit)
    throw Error('Choose between 1 and 12 receipt files at once.')
  const next = new Map(current.map((item) => [item.key, item]))
  let invalid = 0,
    duplicates = 0,
    overflow = 0
  for (const file of files) {
    try {
      if (file.size > MAX_RECEIPT_BYTES) throw Error()
      const receipt = readReceipt(await file.text())
      const key = JSON.stringify(receipt)
      if (next.has(key)) {
        duplicates++
        continue
      }
      if (next.size >= receiptLimit) {
        overflow++
        continue
      }
      next.set(key, {
        receipt,
        received: now,
        key,
        target: 'target' in receipt ? 'desktop' : 'browser',
      })
    } catch {
      invalid++
    }
  }
  return {
    records: Array.from(next.values()).sort(
      (a, b) => Date.parse(b.receipt.checkedAt) - Date.parse(a.receipt.checkedAt),
    ),
    invalid,
    duplicates,
    overflow,
    added: next.size - current.length,
  }
}
export async function fingerprints(settings: RulesSettings): Promise<Expected> {
  const results = await Promise.allSettled(apps.map((app) => expectedReceipt(settings, app)))
  const output: Expected = {}
  results.forEach((res, i) => {
    if (res.status === 'fulfilled') output[apps[i]!] = res.value
  })
  return output
}
export function evaluate(item: RecordItem, expected: Expected, now: number): Result {
  const ref = expected[item.target]
  // A future-dated file must not silently become evidence as the clock advances.
  if (Date.parse(item.receipt.checkedAt) > item.received) return 'future'
  return ref ? compareReceipt(item.receipt, item.target, ref, now) : 'unavailable'
}
export const resultLabel: Record<Result, string> = {
  match: 'Rules matched',
  'different-rules': 'Rules differ',
  'different-pack': 'Catalog differs',
  stale: 'Refresh needed',
  future: 'Clock mismatch',
  unavailable: 'Unable to compare',
  'wrong-device': 'Wrong app',
}
export function devicePlan(settings: RulesSettings) {
  const model = compileImpact(settings)
  return apps.map((target) => {
    const count = target === 'browser' ? model.blocked.length : model.desktop.size
    const checks = model.check(target)
    const conflicts = checks.filter((row) => row.verdict !== 'pass')
    const problem = transferProblem(settings, target, count)
    return { target, count, checks, conflicts, problem, ready: !problem && !conflicts.length }
  })
}

// Explicit field selection keeps hostnames, file names, precise times, revision IDs
// and policy fingerprints out of the portable summary.
export function deviceReport(
  records: RecordItem[],
  expected: Expected,
  settings: RulesSettings,
  now: number,
) {
  return {
    kind: 'aegis-device-review',
    version: 1,
    catalog: rulePack.version,
    evidence:
      'Unsigned historical observations only. A match cannot prove current installation or reachability.',
    apps: devicePlan(settings).map((p) => ({
      target: p.target,
      entries: p.count,
      siteChecks: p.checks.length,
      conflicts: p.conflicts.length,
      transferReady: p.ready,
      observations: records
        .filter((r) => r.target === p.target)
        .map((r) => ({ outcome: evaluate(r, expected, now) })),
    })),
  }
}
