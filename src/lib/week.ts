import {
  clockLabel,
  readSchedule,
  scheduleWindow,
  weekSegments,
  weekdays,
  type Week,
  type WeekWindow,
} from '../../extension/schedule.js'
import { rulePack } from './blocklists'

export const dayOrder = [1, 2, 3, 4, 5, 6, 0]
const workDays = [1, 2, 3, 4, 5]
const everyDay = [0, 1, 2, 3, 4, 5, 6]
export const examples: Record<string, WeekWindow[]> = {
  'Work week': [
    { days: workDays, start: '08:00', end: '12:00', policyId: 'focus' },
    { days: workDays, start: '13:00', end: '17:00', policyId: 'workplace' },
    { days: [1, 3, 5], start: '19:00', end: '21:00', policyId: 'creative-allowed' },
    { days: [0, 6], start: '09:00', end: '12:00', policyId: 'strict-no-ai' },
  ],
  'Study time': [
    { days: workDays, start: '09:00', end: '15:30', policyId: 'school-exam' },
    { days: [1, 2, 3, 4], start: '17:00', end: '19:30', policyId: 'research-no-chat' },
    { days: [0], start: '16:00', end: '18:00', policyId: 'focus' },
  ],
  Evenings: [
    { days: everyDay, start: '21:00', end: '07:00', policyId: 'strict-no-ai' },
    { days: [0, 6], start: '14:00', end: '18:00', policyId: 'creative-allowed' },
  ],
  'Empty week': [],
}

export function createWeek(windows: WeekWindow[]): Week {
  if (!windows.length) return { version: 2, windows: [] }
  return readSchedule({ version: 2, windows }, rulePack)!
}
export function policyTitle(id: string) {
  return rulePack.policies.find((p) => p.id === id)?.name ?? 'Custom policy'
}

export function dayLabel(days: number[]) {
  if (days.length === 7) return 'Every day'
  const key = days.slice().sort().join('')
  if (key === '12345') return 'Mon–Fri'
  if (key === '06') return 'Sat–Sun'
  return dayOrder
    .filter((d) => days.includes(d))
    .map((d) => weekdays[d].slice(0, 3))
    .join(', ')
}
export function timeLabel(w: WeekWindow) {
  return w.start + '–' + w.end + (w.end < w.start ? ' +1' : '')
}
export function duration(value: number) {
  return (
    [value >= 60 ? Math.floor(value / 60) + 'h' : '', value % 60 ? (value % 60) + 'm' : '']
      .filter(Boolean)
      .join(' ') || '0h'
  )
}
export function weekStats(plan: Week) {
  const bands = weekSegments(plan.windows)
  const minutes = bands.flat().reduce((sum, x) => sum + x.end - x.start, 0)
  return { bands, minutes, days: bands.filter((row) => row.length > 0).length }
}
export function changes(plan: Week, now: number) {
  if (!plan.windows.length) return []
  const events = []
  let at = now
  for (let i = 0; i < 4; i++) {
    const step = scheduleWindow(plan, at)
    events.push(step)
    at = step.next
  }
  return events
}

// A 24-hour sample in local wall time. Alarm calculations use real instants,
// so this illustration can differ on days when clocks change.
export function dayTrace(plan: Week, day: number, at: number) {
  const week = weekSegments(plan.windows)
  const parts = week[day]
  const selected = parts.find((span) => span.start <= at && at < span.end)
  const next = parts.find((span) => span.start > at)
  if (selected) {
    const end = plan.windows[selected.index].end
    return { index: selected.index, until: end + (selected.end === 1440 ? ' next day' : '') }
  }
  if (next) return { index: -1, until: clockLabel(next.start) }
  for (let offset = 1; offset <= 7; offset++) {
    const d = (day + offset) % 7
    if (week[d].length)
      return { index: -1, until: weekdays[d] + ' ' + clockLabel(week[d][0].start) }
  }
  return { index: -1, until: '' }
}

export type WeekSnapshot = { plan: Week; label: string }
export function initialHistory() {
  return {
    past: [] as WeekSnapshot[],
    present: { plan: createWeek(examples['Work week']), label: 'Work week' },
    future: [] as WeekSnapshot[],
  }
}
export type WeekHistory = ReturnType<typeof initialHistory>
export function weekEdit(
  history: WeekHistory,
  edit: WeekSnapshot | 'undo' | 'redo' | 'reset',
): WeekHistory {
  if (edit === 'reset') return initialHistory()
  const { past, present, future } = history
  if (edit === 'undo')
    return past.length
      ? { past: past.slice(0, -1), present: past[past.length - 1], future: [present, ...future] }
      : history
  if (edit === 'redo')
    return future.length
      ? { past: [...past, present], present: future[0], future: future.slice(1) }
      : history
  if (JSON.stringify(edit) === JSON.stringify(present)) return history
  return { past: [...past, present].slice(-20), present: edit, future: [] }
}
