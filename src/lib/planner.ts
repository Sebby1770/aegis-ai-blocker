import { rulePack } from './blocklists'
import { catalog, type Requirement } from './impact'
import { addRequirements, presetDraft, reviewDraft, transferProblem } from './guided-setup'
import { policies } from './policies'
import type { RulesSettings } from './rules-storage'

export type Priority = 'exceptions' | 'coverage'
export const examples = [
  {
    name: 'Software development',
    work: ['api.openai.com', 'cursor.com'],
    block: ['chatgpt.com', 'claude.ai'],
  },
  {
    name: 'Research',
    work: ['perplexity.ai', 'bing.com'],
    block: ['chatgpt.com', 'gemini.google.com'],
  },
  {
    name: 'Design',
    work: ['midjourney.com', 'runwayml.com'],
    block: ['chatgpt.com', 'perplexity.ai'],
  },
]

export function withExample(
  lines: Record<Requirement, string>,
  example: (typeof examples)[number],
) {
  const append = (text: string, more: string[]) =>
    [...new Set([...text.split(/\r?\n/), ...more])].filter(Boolean).join('\n')
  return {
    mustWork: append(lines.mustWork, example.work),
    mustBlock: append(lines.mustBlock, example.block),
  }
}

function candidate(draft: RulesSettings, base: RulesSettings) {
  const switches =
    Number(base.strictMode !== draft.strictMode) +
    rulePack.categories.filter(
      (c) => base.enabledCategories[c.id] !== draft.enabledCategories[c.id],
    ).length
  const review = reviewDraft(draft, 'both')
  // A proposed exception only counts when every check passes in both apps.
  const settings = review.canResolve ? review.proposed : draft
  const model = review.canResolve ? review.revised : review.model
  const checks = review.canResolve ? review.revisedChecks : review.checks
  const problems = Array.from(
    new Set(
      [
        transferProblem(settings, 'browser', model.desktop.size),
        transferProblem(settings, 'desktop', model.desktop.size),
      ].filter(Boolean),
    ),
  )
  const rows = checks.slice(0, checks.length / 2).map((browser, i) => {
    const desktop = checks[i + checks.length / 2]!
    return {
      host: browser.host,
      kind: browser.kind,
      browser,
      desktop,
      pass: browser.verdict === 'pass' && desktop.verdict === 'pass',
    }
  })
  const conflicts = rows.filter((r) => !r.pass).length
  const allow = settings.allowDomains.slice(draft.allowDomains.length)
  const block = settings.blockDomains.slice(draft.blockDomains.length)
  const categoryCoverage = rulePack.categories.map((group) => {
    const members = group.services.flatMap((s) => s.domains)
    return {
      id: group.id,
      name: group.name,
      total: members.length,
      blocked: members.filter(
        (host) => model.desktop.has(host) && model.trace(host, 'browser').blocked,
      ).length,
    }
  })
  const coverage = categoryCoverage.reduce((count, c) => count + c.blocked, 0)
  const changes = allow.length + block.length
  const preset = policies.find((p) => p.id === settings.activePolicyId)
  return {
    switches,
    id: preset?.id ?? 'custom',
    name: preset?.name ?? 'Custom policy',
    settings,
    rows,
    conflicts,
    allow,
    block,
    changes,
    problems,
    categoryCoverage,
    coverage,
    ready: !problems.length && !conflicts,
    browserCount: model.blocked.length,
    desktopCount: model.desktop.size,
    initialConflicts: review.conflicts.length,
  }
}

export type Plan = ReturnType<typeof candidate>

export function comparePolicies(base: RulesSettings, lines: Record<Requirement, string>) {
  const draft = addRequirements(base, lines)
  if (!draft.mustWork.length && !draft.mustBlock.length)
    throw new Error('Add at least one site or choose an example to compare policies.')
  // Every candidate inherits these lists. Avoid compiling large, untransferable batches.
  if (
    [draft.allowDomains, draft.blockDomains, draft.mustWork, draft.mustBlock].some(
      (list) => list.length > 500,
    )
  )
    throw new Error(
      'The browser accepts up to 500 names per list. Reduce your lists or use guided setup for desktop.',
    )
  const ids = new Set([base.activePolicyId, ...policies.map((p) => p.id)])
  return [...ids].map((id) => candidate(presetDraft(draft, id), base))
}

export function rankPlans(plans: Plan[], priority: Priority) {
  // Stable order keeps the user's current preset first when results tie.
  return [...plans].sort(
    (a, b) =>
      Number(b.ready) - Number(a.ready) ||
      a.conflicts - b.conflicts ||
      (priority === 'coverage' ? b.coverage - a.coverage : a.changes - b.changes) ||
      (priority === 'coverage' ? a.changes - b.changes : 0) ||
      a.switches - b.switches ||
      b.coverage - a.coverage,
  )
}

// Explicit aggregate fields only. The report can travel without sharing site checks or exceptions.
export function comparisonReport(plans: Plan[], priority: Priority) {
  return {
    kind: 'aegis-policy-comparison',
    version: 1,
    packVersion: rulePack.version,
    priority,
    evidence:
      'Local predictions for the browser and desktop. No device readback or connectivity test.',
    catalogSize: catalog.length,
    candidates: rankPlans(plans, priority).map((plan) => ({
      preset: plan.id,
      ready: plan.ready,
      sites: plan.rows.length,
      unresolved: plan.conflicts,
      extraAllows: plan.allow.length,
      extraBlocks: plan.block.length,
      blockedOnBoth: plan.coverage,
      browserRules: plan.browserCount,
      desktopEntries: plan.desktopCount,
    })),
  }
}
