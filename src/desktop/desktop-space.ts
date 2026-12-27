import { weekSegments, type Week } from '../../extension/schedule.js'
import { presetDraft, transferProblem } from '../lib/guided-setup'
import { compileImpact } from '../lib/impact'
import type { Space } from '../lib/space'
import { defaultSettings, type RulesSettings } from '../lib/rules-storage'
import { starterSpace } from '../lib/space-preview'
import { dayOrder, weekStats } from '../lib/week'
import { desktopPolicyName } from './desktop-rules'
import { mergeDesktopChecks } from './import-policy'

export type OpenSpace = Space & { example?: boolean }

export function spaceExample(index: number): OpenSpace {
  return {
    ...starterSpace(index, {
      ...defaultSettings(),
      mustBlock: ['chatgpt.com'],
      mustWork: ['github.com'],
    }),
    example: true,
  }
}

// Presets change category switches only. Match the Space's exceptions in every
// period and keep both sets of checks, including opposing goals, for review.
export function desktopSpacePolicies(space: OpenSpace, current: RulesSettings) {
  const base = mergeDesktopChecks(current, space.settings)
  return [null, ...space.plan.windows].map((period, index) => {
    const settings = period ? presetDraft(base, period.policyId) : base
    const model = compileImpact(settings)
    const checks = model.check('desktop')
    return {
      index: index - 1,
      period,
      settings,
      model,
      title: desktopPolicyName(settings),
      conflicts: checks.filter((check) => check.verdict !== 'pass'),
      total: checks.length,
      problem: transferProblem(settings, 'desktop', model.desktop.size),
    }
  })
}

export type DesktopSpacePolicy = ReturnType<typeof desktopSpacePolicies>[number]

// Locate the first point at which this preset actually runs. A fully covered
// week has no normal hours, but its base policy can still be copied manually.
export function previewPoint(plan: Week, index: number) {
  const bands = weekSegments(plan.windows)
  for (const day of dayOrder) {
    let minute = 0
    for (const span of bands[day]) {
      if (index === -1 && minute < span.start) return { day, minute }
      if (span.index === index) return { day, minute: span.start }
      minute = span.end
    }
    if (index === -1 && minute < 1440) return { day, minute }
  }
  return null
}

// Each minute belongs to exactly one segment or the normal policy. Desktop
// entries persist outside a browser window, even during a browser exception.
export function browserCoverage(plan: Week, rows: DesktopSpacePolicy[], host: string) {
  const { bands, minutes } = weekStats(plan)
  const week = 7 * 1440
  const byPolicy = [week - minutes, ...plan.windows.map(() => 0)]
  for (const { index, start, end } of bands.flat()) byPolicy[index + 1] += end - start
  const blocked = rows.reduce(
    (total, row) =>
      total + (row.model.trace(host, 'browser').blocked ? byPolicy[row.index + 1] : 0),
    0,
  )
  return { blocked, open: week - blocked }
}
