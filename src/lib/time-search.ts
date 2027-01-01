import { findTime, type TimeSlot, type TimeForecast } from '../../extension/time-finder.js'
import { timeGoals, type TimeGoal } from '../../extension/time-goals.js'
import { matchPolicyId } from './policies'
import { policyTitle } from './week'
import { checkWeek } from './week-checks'
import type { Space } from './space'

export type SearchInput = {
  allow: string
  block: string
  length: string
  period: 'day' | 'any' | 'custom'
  from: string
  to: string
}
export type TimeQuery = {
  goals: TimeGoal[]
  minutes: number
  hours: [number, number]
}

function wallMinute(text: string) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text)) throw Error('Enter both times.')
  return Number(text.slice(0, 2)) * 60 + Number(text.slice(3))
}

export function parseSearch(input: SearchInput): TimeQuery {
  const goals = timeGoals(input.allow, input.block)
  const minutes = Number(input.length)
  if (!/^\d{1,4}$/.test(input.length) || minutes < 1 || minutes > 1440)
    throw Error('Choose 1 to 1,440 whole minutes.')
  if (input.period === 'day') return { goals, minutes, hours: [480, 1200] }
  if (input.period === 'any') return { goals, minutes, hours: [0, 1440] }
  const from = wallMinute(input.from)
  const to = wallMinute(input.to)
  if (from === to) throw Error('Choose different times, or choose Any time for the whole day.')
  return { goals, minutes, hours: [from, to] }
}

// Resolve potentially large policies only when their sources change. Clock
// ticks and form edits reuse all the compiled lookups.
export function prepareSearch(space: Space) {
  const rows = checkWeek(space.plan, space.settings).map(row => ({
    ...row,
    title: row.period ? row.title : policyTitle(matchPolicyId(space.settings)),
  }))
  return { space, rows }
}

export function searchSpace(
  source: ReturnType<typeof prepareSearch>,
  query: TimeQuery,
  now: number,
  fixed?: ReadonlySet<string>,
) {
  const rows = source.rows.map(row => {
    const checks = query.goals.map(goal => {
      const trace = row.model.trace(goal.host, 'browser')
      const desktop = fixed?.has(goal.host) ?? false
      const blocked = trace.blocked || desktop
      return {
        host: goal.host,
        blocked,
        ok: goal.blocked === blocked,
        reason: desktop ? 'Exact entry in the desktop list.' : trace.reason,
      }
    })
    return { title: row.title, checks, match: checks.every(c => c.ok) }
  })
  const forecast = findTime({
    windows: source.space.plan.windows,
    matches: rows.map(row => row.match),
    minutes: query.minutes,
    hours: query.hours,
    now,
  })
  const inUse = new Set(forecast.days.flatMap(day =>
    day.segments.filter(s => s.eligible).map(s => s.row)))
  const impossible = query.goals.filter((_, index) =>
    !rows.some((row, i) => inUse.has(i) && row.checks[index].ok))
  return {
    ...forecast, rows, impossible, query,
    conflict: source.rows.some(row => row.conflicts.length),
    name: source.space.name,
  }
}
export type SearchResult = ReturnType<typeof searchSpace>

export function choicesForDay(result: TimeForecast, dayIndex: number) {
  const day = result.days[dayIndex]
  return result.slots.filter(s => s.start >= day.start && s.start < day.end)
}

export function latestStart(result: TimeForecast, slot: TimeSlot) {
  const day = result.days.find(d => slot.start >= d.start && slot.start < d.end)!
  return Math.min(day.end - 60_000, slot.until - (slot.end - slot.start))
}

export function periodRows(result: SearchResult, start: number, end: number) {
  return result.days.flatMap(day => day.segments)
    .filter(s => s.start < end && start < s.end)
    .map(s => ({
      ...result.rows[s.row],
      start: Math.max(s.start, start),
      end: Math.min(s.end, end),
    }))
}

// Identify the closest policy during eligible hours. A short match can still
// help explain why a long request fails. Ignore unused normal hours.
export function bestPartial(result: SearchResult) {
  const active = result.days.flatMap(d => d.segments).filter(s => s.eligible)
  const score = (row: number) => result.rows[row].checks.filter(c => !c.ok).length
  return active.sort((a, b) => score(a.row) - score(b.row) || a.start - b.start)[0]
}

export function formatTime(ms: number) {
  const d = new Date(ms)
  return [d.getHours(), d.getMinutes()].map(n => String(n).padStart(2, '0')).join(':')
}
export function dayName(ms: number, short = false) {
  return new Date(ms).toLocaleDateString('en-GB', short
    ? { weekday: 'short' }
    : { weekday: 'long', day: 'numeric', month: 'short' })
}
export function timeOffset(ms: number) {
  const offset = -new Date(ms).getTimezoneOffset()
  return 'UTC' + (offset >= 0 ? '+' : '−') + Math.floor(Math.abs(offset) / 60) +
    ':' + String(Math.abs(offset) % 60).padStart(2, '0')
}
export function timeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone?.replaceAll('_', ' ') || 'Local time'
}
export function crossesDate(start: number, end: number) {
  return new Date(start).toDateString() !== new Date(end).toDateString()
}
