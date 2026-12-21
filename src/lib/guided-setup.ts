import { MAX_DESKTOP_ENTRIES } from '../desktop/import-policy'
import { canonicalHost, isDomainBlocked, toValidDomain } from './blocklists'
import { catalog, compileImpact, type Requirement } from './impact'
import { createPolicyBackup, parsePolicyBackup } from './policy-backup'
import { policies, settingsForPolicy } from './policies'
import type { RulesSettings } from './rules-storage'

export type Destination = 'browser' | 'desktop'
export const intentions = { mustWork: 'Keep working', mustBlock: 'Keep blocked' }
export const requirements = Object.keys(intentions) as Requirement[]

export function transferProblem(settings: RulesSettings, target: Destination, count: number) {
  if (target === 'desktop' && count > MAX_DESKTOP_ENTRIES)
    return 'Desktop supports up to 2,000 exact entries including aliases.'
  if (
    target === 'browser' &&
    [settings.mustWork, settings.mustBlock, settings.allowDomains, settings.blockDomains].some(
      (list) => (list?.length ?? 0) > 500,
    )
  )
    return 'The extension supports up to 500 names per list. Shorten the lists before transferring.'
  try {
    parsePolicyBackup(createPolicyBackup(settings))
  } catch {
    return 'The settings file exceeds the transfer limits. Shorten your lists and try again.'
  }
  return ''
}

// Blank lines are fine. Never silently discard an invalid or contradictory requirement.
export function addRequirements(settings: RulesSettings, lines: Record<Requirement, string>) {
  const merged = { mustWork: new Set(settings.mustWork), mustBlock: new Set(settings.mustBlock) }
  for (const kind of requirements) {
    for (const [index, raw] of lines[kind].split(/\r?\n/).entries()) {
      if (!raw.trim()) continue
      const host = canonicalHost(raw)
      if (!host)
        throw new Error(
          intentions[kind] + ' line ' + (index + 1) + ' needs one valid website address.',
        )
      merged[kind].add(host)
      if (merged[kind].size > 2000) throw new Error('Use at most 2,000 checks per list.')
    }
  }
  for (const host of merged.mustWork) {
    if (merged.mustBlock.has(host))
      throw new Error(
        host + ' has opposing checks. Keep it in one list only. Edit existing checks in Impact.',
      )
  }
  return { ...settings, mustWork: [...merged.mustWork], mustBlock: [...merged.mustBlock] }
}

export function presetDraft(base: RulesSettings, id: string) {
  const preset = policies.find((item) => item.id === id)
  const settings = preset ? settingsForPolicy(preset, base.exportFormat) : base
  return {
    ...settings,
    allowDomains: base.allowDomains,
    blockDomains: base.blockDomains,
    mustWork: base.mustWork,
    mustBlock: base.mustBlock,
  }
}

export function prepareDraft(base: RulesSettings, id: string, lines: Record<Requirement, string>) {
  return addRequirements(presetDraft(base, id), lines)
}

export function reviewDraft(draft: RulesSettings, target: Destination | 'both') {
  const model = compileImpact(draft)
  const evaluate = (input: typeof model) =>
    target === 'both' ? [...input.check('browser'), ...input.check('desktop')] : input.check(target)
  const checks = evaluate(model)
  const conflicts = checks.filter((check) => check.verdict !== 'pass')
  const additions = { allowDomains: new Set<string>(), blockDomains: new Set<string>() }
  const explicit = draft.blockDomains
  for (const { host, kind, exception } of conflicts) {
    // Never widen an alias to its parent or erase an existing rule to resolve a conflict.
    if (toValidDomain(host) !== host || exception) continue
    if (kind === 'mustWork') {
      if (explicit.some((name) => name === host || name.endsWith('.' + host))) continue
      additions.allowDomains.add(host)
    } else {
      additions.blockDomains.add(host)
    }
  }
  // A parent allow also removes blocked descendants in the desktop export.
  // Only prune new allows. A desktop block still needs every exact hostname.
  const parents = [...additions.allowDomains]
  for (const host of parents) {
    if (isDomainBlocked(host.slice(host.indexOf('.') + 1), parents).blocked)
      additions.allowDomains.delete(host)
  }
  const proposed = {
    ...draft,
    allowDomains: [...draft.allowDomains, ...additions.allowDomains],
    blockDomains: [...draft.blockDomains, ...additions.blockDomains],
  }
  const revised = conflicts.length ? compileImpact(proposed) : model
  const revisedChecks = conflicts.length ? evaluate(revised) : checks
  // An exception for a parent may defeat a required block on a child.
  // Only offer the batch when the complete set of checks passes.
  const canResolve =
    conflicts.length > 0 && revisedChecks.every((check) => check.verdict === 'pass')
  return { model, checks, conflicts, proposed, revised, revisedChecks, canResolve, additions }
}

// Include aliases, existing custom rules and both sets of requirements, even if
// a hostname is outside the bundled catalog or the net rule count stays flat.
export function compareDrafts(before: RulesSettings, after: RulesSettings, target: Destination, extraHosts: string[] = []) {
  const a = compileImpact(before),
    b = compileImpact(after)
  const names = new Set([
    ...extraHosts,
    ...catalog.map((item) => item.host),
    ...a.blocked,
    ...b.blocked,
    ...a.allowed,
    ...b.allowed,
    ...a.desktop,
    ...b.desktop,
    ...(before.mustWork ?? []),
    ...(before.mustBlock ?? []),
    ...(after.mustWork ?? []),
    ...(after.mustBlock ?? []),
  ])
  const added: string[] = [],
    removed: string[] = []
  for (const host of names) {
    const was = a.trace(host, target).blocked
    const now = b.trace(host, target).blocked
    if (was !== now) (now ? added : removed).push(host)
  }
  return { added: added.sort(), removed: removed.sort() }
}
