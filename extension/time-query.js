import { inspectPolicy } from './enforce.js'
import { inspectWeek, scheduledState } from './schedule.js'
import { findTime } from './time-finder.js'

// Reuse the extension's own policy resolver and exception precedence. Inspect
// each distinct preset just once, even when it runs at several times of day.
export function timeForecast({ pack, base, plan }, goals, minutes, hours, now = Date.now()) {
  function inspect(state) {
    const policy = inspectPolicy(pack, state)
    const title = pack.policies.find(p => p.id === state.activePolicyId)?.name ?? 'Custom'
    const checks = goals.map(goal => {
      const result = policy.trace(goal.host)
      return { ...result, ok: result.blocked === goal.blocked }
    })
    return { title, checks, ok: checks.every(check => check.ok) }
  }
  const normal = inspect(base)
  const scheduled = inspectWeek(plan, window => window.policyId === base.activePolicyId
    ? normal : inspect(scheduledState(base, window)))
  const rows = [normal, ...scheduled]
  const week = findTime({
    windows: plan?.windows ?? [],
    matches: rows.map(row => row.ok),
    minutes, hours, now,
  })
  return { ...week, rows, minutes, hours, goals }
}

// A run may extend across midnight or a policy boundary. The selected start
// must remain on its chosen local date, but the finish may be on another day.
export function lastStart(day, slot) {
  return Math.min(day.end - 60_000, slot.until - (slot.end - slot.start))
}

export function policiesDuring(week, start, end) {
  const periods = []
  for (const day of week.days) {
    for (const span of day.segments) {
      if (span.start >= end || span.end <= start) continue
      const policy = week.rows[span.row]
      const last = periods.at(-1)
      if (last?.policy === policy) last.end = Math.min(end, span.end)
      else periods.push({
        policy,
        start: Math.max(start, span.start),
        end: Math.min(end, span.end),
      })
    }
  }
  return periods
}
