import { toValidDomain } from '../lib/blocklists'
import { compileImpact } from '../lib/impact'
import { reviewDraft, transferProblem } from '../lib/guided-setup'
import type { RulesSettings } from '../lib/rules-storage'
import { matchDomainTrie, trieFor } from '../lib/domain-trie'
import { compareDesktopRules } from './desktop-rules'
import { maxDesktopExceptions } from './setup'
import type { DesktopStatus, SiteReport } from './types'

type Read = Pick<DesktopStatus, 'domains' | 'revision' | 'unavailable' | 'demo'>
type Impact = ReturnType<typeof compileImpact>

export function inspectSites(
  names: string[],
  draft: Impact,
  status: Read | null,
  report: SiteReport | null,
) {
  const installed =
    status?.revision && !status.unavailable ? new Set(status.domains) : null
  const roots = trieFor(status?.domains ?? [])
  const current =
    installed &&
    report &&
    status?.revision === report.revision &&
    names.length === report.mappings.length
  const conflicts = new Set(
    draft
      .check('desktop')
      .filter((c) => c.verdict !== 'pass')
      .map((c) => c.host),
  )
  return names.map((host, index) => {
    const actual = installed?.has(host) ?? null
    const parent = installed && !actual ? matchDomainTrie(roots, host) : ''
    const external = current ? report.mappings[index] : undefined
    const desktop = draft.trace(host, 'desktop')
    const browser = draft.trace(host, 'browser')
    const conflict = conflicts.has(host)
    const changed = actual !== null && desktop.blocked !== actual
    const diverges = desktop.blocked !== browser.blocked
    const other = !!external && external !== 'none'
    return {
      host,
      actual,
      desktop,
      browser,
      parent,
      changed,
      diverges,
      external,
      other,
      conflict,
    }
  })
}
export type SiteRow = ReturnType<typeof inspectSites>[number]

export function siteSummary(rows: SiteRow[], simulated: boolean) {
  const known = rows.every((row) => row.actual !== null)
  const outside = rows.every((row) => row.external !== undefined)
  return {
    kind: 'aegis-site-inspection',
    version: 1,
    simulated,
    scope:
      'Only the submitted sites. Local hosts file and draft predictions. No website or browser installation was tested.',
    compared: rows.length,
    installedBlocks: known ? rows.filter((row) => row.actual).length : null,
    draftBlocks: rows.filter((row) => row.desktop.blocked).length,
    draftConflicts: rows.filter((row) => row.conflict).length,
    draftDifferences: known ? rows.filter((row) => row.changed).length : null,
    browserDifferences: rows.filter((row) => row.diverges).length,
    otherMappings: outside ? rows.filter((row) => row.other).length : null,
  }
}

// Build only the edits the user picked. Never auto-fix existing checks or
// retain a temporary hostname as a new requirement. Recheck all saved goals.
export function previewSiteFixes(settings: RulesSettings, selected: SiteRow[]) {
  if (!selected.length) throw new Error('Select a draft change to review.')
  const mustWork = selected.filter((r) => r.desktop.blocked).map((r) => r.host)
  const mustBlock = selected.filter((r) => !r.desktop.blocked).map((r) => r.host)
  if (selected.some((r) => toValidDomain(r.host) !== r.host)) {
    throw new Error(
      'An exception for a www alias would also change its parent. Review the parent separately.',
    )
  }
  const review = reviewDraft({ ...settings, mustWork, mustBlock }, 'desktop')
  if (!review.canResolve)
    throw new Error(
      'An existing exception or another selection prevents this change. Review the affected names in Exceptions.',
    )
  const { allowDomains, blockDomains } = review.proposed
  if (allowDomains.length + blockDomains.length > maxDesktopExceptions)
    throw new Error(
      'These edits would exceed 500 exceptions. Review existing exceptions first.',
    )
  const next = { ...settings, allowDomains, blockDomains }
  const updated = compileImpact(next)
  const blocked = updated.check('desktop').filter((c) => c.verdict !== 'pass')
  const issue = transferProblem(next, 'desktop', updated.desktop.size)
  const changes = compareDesktopRules([...review.model.desktop], [...updated.desktop])
  return {
    next,
    changes,
    blocked,
    issue,
    allows: [...review.additions.allowDomains],
    blocks: [...review.additions.blockDomains],
    ready: !issue && !blocked.length,
  }
}
