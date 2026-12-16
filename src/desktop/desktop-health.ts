import { canonicalHost } from '../lib/blocklists'
import type { Requirement } from '../lib/impact'
import { compareDesktopRules } from './desktop-rules'
import type { Recovery } from './recovery'
import type { DesktopStatus } from './types'

export type Installation = {
  state:
    'unknown' | 'initial' | 'confirmed' | 'fileChanged' | 'legacy' | 'changed'
  repair?: ReturnType<typeof compareDesktopRules>
}

// The helper revision describes the complete hosts file, including entries
// belonging to other apps. Only compare our own exact names to diagnose drift.
export function inspectInstallation(
  status: DesktopStatus | null,
  receipt: Recovery | null,
): Installation {
  if (!status || status.unavailable || !status.revision)
    return { state: 'unknown' }
  if (!receipt || receipt.demo !== Boolean(status.demo))
    return { state: 'initial' }
  const unchanged = status.revision === receipt.revision
  if (!receipt.installed) {
    return {
      state:
        unchanged && receipt.count === status.domains.length
          ? 'confirmed'
          : 'legacy',
    }
  }
  const repair = compareDesktopRules(status.domains, receipt.installed)
  if (repair.added.length || repair.removed.length)
    return { state: 'changed', repair }
  return { state: unchanged ? 'confirmed' : 'fileChanged' }
}

type Site = { host: string; kind?: Requirement }
export const batchLimit = 100
export function parseSites(text: string) {
  const names = new Set<string>()
  const rows = text.split(/\r?\n/)
  for (const [index, row] of rows.entries()) {
    if (!row.trim()) continue
    const host = canonicalHost(row)
    if (!host)
      throw new Error(
        'Enter one valid website address on line ' + (index + 1) + '.',
      )
    names.add(host)
    if (names.size > batchLimit)
      throw new Error(
        'Compare up to ' + batchLimit + ' additional sites at a time.',
      )
  }
  return [...names]
}

export function compareSites(
  checks: Site[],
  names: string[],
  installed: string[] | null,
  draft: ReadonlySet<string>,
  confirmed?: string[],
) {
  const seen = new Set(checks.map((c) => c.host))
  const sites: Site[] = [
    ...checks,
    ...names.filter((host) => !seen.has(host)).map((host) => ({ host })),
  ]
  const current = installed ? new Set(installed) : null
  const baseline = confirmed ? new Set(confirmed) : null
  const rows = sites.map(({ host, kind }) => {
    const actual = current?.has(host) ?? null
    const proposed = draft.has(host)
    const expected = kind ? kind === 'mustBlock' : null
    const installedConflict =
      expected !== null && actual !== null && actual !== expected
    const draftConflict = expected !== null && proposed !== expected
    const changed = actual !== null && actual !== proposed
    return {
      host,
      kind,
      actual,
      proposed,
      installedConflict,
      draftConflict,
      changed,
      needsReview: installedConflict || draftConflict || changed,
    }
  })
  return {
    rows,
    installedConflicts: current
      ? rows.filter((r) => r.installedConflict).length
      : null,
    draftConflicts: rows.filter((r) => r.draftConflict).length,
    repairConflicts: baseline
      ? checks.filter(
          (c) => c.kind && baseline.has(c.host) !== (c.kind === 'mustBlock'),
        ).length
      : null,
    differences: current ? rows.filter((r) => r.changed).length : null,
    checkCount: checks.length,
  }
}

// Export only aggregate observations. Never include raw inputs, fingerprints,
// file revisions, environment details, or user-defined names.
export function diagnosticReport(
  installation: Installation,
  comparison: ReturnType<typeof compareSites>,
  readAt: Date,
  demo: boolean,
) {
  return {
    kind: 'aegis-desktop-diagnostics',
    version: 1,
    simulated: demo,
    checkedAt: readAt.toISOString(),
    scope:
      'Aegis managed entries at the last local read. No connectivity or identity verification.',
    comparison: installation.state,
    missingRules:
      installation.repair?.added.length ??
      (['confirmed', 'fileChanged'].includes(installation.state) ? 0 : null),
    unexpectedRules:
      installation.repair?.removed.length ??
      (['confirmed', 'fileChanged'].includes(installation.state) ? 0 : null),
    checks: comparison.checkCount,
    installedConflicts: comparison.installedConflicts,
    draftConflicts: comparison.draftConflicts,
    comparisons: comparison.rows.length,
    differentOutcomes: comparison.differences,
  }
}
