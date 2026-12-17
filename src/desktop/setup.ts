import { rulePack } from '../lib/blocklists'
import { addRequirements, presetDraft, reviewDraft, transferProblem } from '../lib/guided-setup'
import { catalog, type Requirement } from '../lib/impact'
import { defaultSettings, type RulesSettings } from '../lib/rules-storage'
import { compareDesktopRules, desktopDomains } from './desktop-rules'
import { sameDraft } from './desktop-library'

export const maxDesktopChecks = 100
export const maxDesktopExceptions = 500

export const desktopPolicies = [
  {
    id: 'standard',
    name: 'Standard',
    tagline: 'Block all categories, excluding strict-only services',
  },
  ...rulePack.policies,
]
export function chooseDesktopPreset(base: RulesSettings, id: string) {
  if (id === 'standard') {
    return {
      ...base,
      ...defaultSettings(),
      exportFormat: base.exportFormat,
      allowDomains: base.allowDomains,
      blockDomains: base.blockDomains,
    }
  }
  if (id === 'custom') return base
  return presetDraft(base, id)
}

const services = rulePack.categories.flatMap((category) =>
  category.services.map((service) => ({ ...service, category: category.name })),
)
export function matchingServices(input: string) {
  const query = input.trim().toLowerCase()
  return services.filter((item) =>
    [item.name, item.category, ...item.domains].some((value) =>
      value.toLowerCase().includes(query),
    ),
  )
}

type Lines = Record<Requirement, string>
const checkCount = (s: RulesSettings) => (s.mustWork?.length ?? 0) + (s.mustBlock?.length ?? 0)
const exceptionCount = (s: RulesSettings) => s.allowDomains.length + s.blockDomains.length

export function planDesktopSetup(base: RulesSettings, id: string, lines: Lines) {
  const preset = chooseDesktopPreset(base, id)
  // Avoid retaining raw URLs or silently truncating a pasted list.
  if (Object.values(lines).some((value) => value.length > 210_000))
    throw new Error('Shorten the pasted list to 100 site addresses or fewer.')
  let draft: RulesSettings
  try {
    draft = addRequirements(preset, lines)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Check the site addresses.'
    throw new Error(reason.replace('in Impact.', 'in Policy checks.'), { cause: error })
  }
  // A reviewed import can already contain more than the local editing limit.
  // Keep those checks in full, but never use setup to add more.
  if (checkCount(draft) > Math.max(checkCount(base), maxDesktopChecks))
    throw new Error('Use up to 100 checks in total, including the checks you already have.')
  const review = reviewDraft(draft, 'desktop')
  const before = desktopDomains(base)
  function inspect(settings: RulesSettings, revised: boolean) {
    const model = revised ? review.revised : review.model
    const checks = revised ? review.revisedChecks : review.checks
    const entries = [...model.desktop]
    const changes = compareDesktopRules(before, entries)
    const affected = new Set(changes.added)
    const highRisk = Array.from(
      new Set(
        catalog.filter((c) => c.risk === 'high' && affected.has(c.host)).map((c) => c.service),
      ),
    )
    const problem =
      exceptionCount(settings) > Math.max(exceptionCount(base), maxDesktopExceptions)
        ? 'These fixes would exceed 500 exceptions. Choose another policy or remove some exceptions first.'
        : transferProblem(settings, 'desktop', entries.length)
    const conflicts = checks.filter((check) => check.verdict !== 'pass')
    return {
      settings,
      checks,
      entries,
      changes,
      highRisk,
      problem,
      conflicts,
      changed: !sameDraft(base, settings),
      ready: !problem && !conflicts.length,
    }
  }
  const original = inspect(draft, false)
  const proposed = review.canResolve ? inspect(review.proposed, true) : null
  return {
    original,
    proposed,
    addedChecks: checkCount(draft) - checkCount(base),
    // Only display fixes as a batch once all checks pass under the proposed policy.
    allows: proposed ? [...review.additions.allowDomains] : [],
    blocks: proposed ? [...review.additions.blockDomains] : [],
  }
}
export type SetupPlan = ReturnType<typeof planDesktopSetup>
