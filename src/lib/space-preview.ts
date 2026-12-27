import { weekSegments } from '../../extension/schedule.js'
import { catalog } from './impact'
import { presetDraft } from './guided-setup'
import type { RulesSettings } from './rules-storage'
import type { Space } from './space'
import { checkWeek } from './week-checks'
import { createWeek, policyTitle } from './week'

const weekdays = [1, 2, 3, 4, 5]
const weekend = [0, 6]
const all = [0, 1, 2, 3, 4, 5, 6]
export const starters = [
  {
    name: 'Studio',
    normal: 'creative-allowed',
    description: 'Create by day. Switch off at night.',
    windows: [
      { days: weekdays, start: '09:00', end: '12:00', policyId: 'focus' },
      { days: weekdays, start: '13:00', end: '17:00', policyId: 'workplace' },
      { days: all, start: '20:00', end: '08:00', policyId: 'strict-no-ai' },
      { days: weekend, start: '09:00', end: '13:00', policyId: 'strict-no-ai' },
    ],
  },
  {
    name: 'Study',
    normal: 'school-exam',
    description: 'Short windows for research.',
    windows: [
      { days: weekdays, start: '15:30', end: '17:30', policyId: 'research-no-chat' },
      { days: weekend, start: '10:00', end: '13:00', policyId: 'research-no-chat' },
    ],
  },
  {
    name: 'After hours',
    normal: 'focus',
    description: 'Keep evenings free of AI tools.',
    windows: [{ days: all, start: '18:00', end: '08:00', policyId: 'strict-no-ai' }],
  },
]

export function starterSpace(index: number, base: RulesSettings): Space {
  const { name, normal, windows } = starters[index]
  return { name, settings: presetDraft(base, normal), plan: createWeek(windows) }
}

export function mergeGoals(space: Space, local: RulesSettings) {
  const settings = { ...space.settings }
  for (const field of ['mustWork', 'mustBlock'] as const) {
    const list = [...new Set([...(local[field] ?? []), ...(settings[field] ?? [])])]
    if (list.length > 500)
      throw Error(
        'Your combined site checks exceed 500 entries in a list. Review the checks first.',
      )
    if (list.length || settings[field] || local[field]) settings[field] = list
  }
  if (settings.mustWork?.some((host) => settings.mustBlock?.includes(host)))
    throw Error('This space conflicts with a saved site goal. Review your site checks first.')
  return { ...space, settings }
}

export function compileSpace(space: Space) {
  const rows = checkWeek(space.plan, space.settings)
  const bands = weekSegments(space.plan.windows)
  const conflicts = rows.flatMap((row) =>
    row.conflicts.map((c) => ({ ...c, window: row.index + 1, title: row.title })),
  )
  return { space, rows, bands, conflicts }
}
type Compiled = ReturnType<typeof compileSpace>
export type Change = 'allowed' | 'blocked' | 'opens' | 'closes'
export const changeText = {
  allowed: 'Allowed in both',
  blocked: 'Blocked in both',
  opens: 'Newly allowed',
  closes: 'Newly blocked',
}

// A policy is constant between two successive boundaries of either schedule.
// Merge those boundaries first so even a one-minute exception is counted exactly.
export function compareWeek(before: Compiled, after: Compiled, host: string) {
  function verdicts(model: Compiled) {
    return model.rows.map((row) => ({
      ...row.model.trace(host, 'browser'),
      title: row.period ? row.title : policyTitle(model.space.settings.activePolicyId),
      normal: !row.period,
    }))
  }
  const old = verdicts(before),
    next = verdicts(after)
  const minutes: Record<Change, number> = { allowed: 0, blocked: 0, opens: 0, closes: 0 }
  const days = before.bands.map((left, day) => {
    const right = after.bands[day]
    const boundaries = [
      ...new Set([0, 1440, ...left.concat(right).flatMap((b) => [b.start, b.end])]),
    ].sort((a, b) => a - b)
    return boundaries.slice(0, -1).map((start, i) => {
      const end = boundaries[i + 1]
      const slot = (bands: typeof left) =>
        1 + (bands.find((span) => start >= span.start && start < span.end)?.index ?? -1)
      const from = old[slot(left)],
        to = next[slot(right)]
      const change: Change = from.blocked
        ? to.blocked
          ? 'blocked'
          : 'opens'
        : to.blocked
          ? 'closes'
          : 'allowed'
      minutes[change] += end - start
      return { start, end, from, to, change }
    })
  })
  return {
    days,
    minutes,
    before: minutes.allowed + minutes.closes,
    after: minutes.allowed + minutes.opens,
  }
}

export function catalogChanges(before: Compiled, after: Compiled) {
  return catalog
    .flatMap((item) => {
      const { minutes, days } = compareWeek(before, after, item.host)
      const total = minutes.opens + minutes.closes
      if (!total) return []
      const first = [1, 2, 3, 4, 5, 6, 0]
        .flatMap((day) =>
          days[day]
            .filter((span) => span.change === 'opens' || span.change === 'closes')
            .map((span) => ({ day, at: span.start })),
        )
        .at(0)!
      return [{ ...item, ...first, opens: minutes.opens, closes: minutes.closes, total }]
    })
    .sort((a, b) => b.total - a.total || a.host.localeCompare(b.host))
}
