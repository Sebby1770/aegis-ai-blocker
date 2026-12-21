// A plan contains up to eight recurring windows. Days are local starting days,
// with Sunday = 0. Save the normal policy separately, even across restarts.
export const MAX_WINDOWS = 8
export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const hhmm = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const minute = 60_000
const dayLength = 1440

function readWindow(value, pack, index) {
  const { days, start, end, policyId } = value ?? {}
  const label = 'Window ' + (index + 1) + ' · '
  if (!Array.isArray(days) || !days.length || days.length > 7 ||
      Array.from(days).some(day => !Number.isInteger(day) || day < 0 || day > 6) || new Set(days).size !== days.length)
    throw new Error(label + 'Choose one or more starting days.')
  if (typeof start !== 'string' || typeof end !== 'string' || !hhmm.test(start) || !hhmm.test(end) || start === end)
    throw new Error(label + 'Choose different start and end times.')
  if (!pack.policies.some(policy => policy.id === policyId))
    throw new Error(label + 'The scheduled preset is unavailable. Choose another preset or turn off the schedule.')
  return { days: [...days].sort(), start, end, policyId }
}

function minutes(time) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export function clockLabel(time) {
  return String(Math.floor(time / 60)).padStart(2, '0') + ':' + String(time % 60).padStart(2, '0')
}

// Split overnight spans at midnight so validation, the chart and alarms all
// agree, including Saturday → Sunday. Adjacent ranges may touch at a boundary.
export function weekSegments(windows) {
  const week = Array.from({ length: 7 }, () => [])
  windows.forEach(({ days, start, end }, index) => {
    const from = minutes(start)
    const to = minutes(end)
    for (const day of days) {
      week[day].push({ index, start: from, end: from < to ? to : dayLength })
      if (to < from && to > 0) week[(day + 1) % 7].push({ index, start: 0, end: to })
    }
  })
  for (const spans of week) spans.sort((a, b) => a.start - b.start)
  return week
}

export function readSchedule(value, pack) {
  if (value === null) return null
  // 2.7 stored a single window directly. Reject unknown envelopes instead
  // of silently dropping hours when loading an unfamiliar version.
  const raw = value?.version === undefined && value?.windows === undefined
    ? [value] : value?.version === 2 ? value.windows : null
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_WINDOWS)
    throw new Error('Choose between 1 and ' + MAX_WINDOWS + ' weekly windows.')
  const windows = Array.from(raw, (entry, index) => readWindow(entry, pack, index))
  weekSegments(windows).forEach((spans, day) => {
    for (let i = 1; i < spans.length; i++) {
      const previous = spans[i - 1]
      const current = spans[i]
      if (previous.end > current.start) {
        throw new Error('Windows ' + (previous.index + 1) + ' and ' + (current.index + 1) +
          ' overlap on ' + weekdays[day] + ' at ' + clockLabel(current.start) + '. Adjust the hours or starting days.')
      }
    }
  })
  return { version: 2, windows }
}

// Scan actual minutes, not 24-hour offsets. A daylight saving gap can skip a
// boundary or an entire window, and a repeated hour can re-enter it. The
// compact week lookup also distinguishes adjacent presets and full-week plans.
export function scheduleWindow(schedule, now = Date.now()) {
  if (!schedule) return { active: false, next: null, current: null, upcoming: null }
  const windows = schedule.windows ?? [schedule]
  const lookup = new Uint8Array(7 * dayLength)
  weekSegments(windows).forEach((spans, day) => {
    const offset = day * dayLength
    for (const { index, start, end } of spans) lookup.fill(index + 1, offset + start, offset + end)
  })
  const date = new Date(now)
  const slot = () => lookup[date.getDay() * dayLength + date.getHours() * 60 + date.getMinutes()]
  const initial = slot()
  const limit = now + 15 * dayLength * minute
  for (let next = Math.floor(now / minute) * minute + minute; next <= limit; next += minute) {
    date.setTime(next)
    const following = slot()
    if (following !== initial) return {
      active: !!initial, next,
      current: windows[initial - 1] ?? null,
      upcoming: windows[following - 1] ?? null,
    }
  }
  throw new Error('Cannot calculate the next change. Check your device clock.')
}

export function scheduledState(base, window) {
  return { ...base, paused: false, resumeAt: null, activePolicyId: window.policyId,
    strictMode: false, enabledCategories: {} }
}

// Check every distinct preset against the same saved exceptions and checks.
// The worker and preview both use this order so a conflict names its window.
export function inspectWeek(plan, inspect) {
  const checked = new Map()
  for (const window of plan?.windows ?? []) {
    if (!checked.has(window.policyId)) checked.set(window.policyId, inspect(window))
  }
  return (plan?.windows ?? []).map(window => checked.get(window.policyId))
}

// Offer sensible hours in a free gap. Existing ranges always keep their times.
// The editor still requires a review and save before any choice takes effect.
export function suggestWindow(windows, pack) {
  if (windows.length >= MAX_WINDOWS) return null
  const week = weekSegments(windows)
  const policyId = pack.policies.find(p => !windows.some(w => w.policyId === p.id))?.id ?? pack.policies[0].id
  const free = (day, from, to) => !week[day].some(({ start, end }) => start < to && end > from)
  for (const [days, start, end] of [
    [[1, 2, 3, 4, 5], 18, 21],
    [[6, 0], 9, 12],
    [[1, 2, 3, 4, 5], 9, 12],
  ]) {
    if (days.every(day => free(day, start * 60, end * 60)))
      return { policyId, days, start: clockLabel(start * 60), end: clockLabel(end * 60) }
  }
  for (const day of [1, 2, 3, 4, 5, 6, 0]) {
    let from = 0
    for (const span of [...week[day], { start: dayLength }]) {
      if (from < span.start) {
        const end = Math.min(from + 120, span.start) % dayLength
        return { policyId, days: [day], start: clockLabel(from), end: clockLabel(end) }
      }
      from = span.end
    }
  }
  return null
}
