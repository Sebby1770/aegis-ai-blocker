// Recurring windows use the device's current local clock. The stored normal
// policy never becomes the scheduled preset, even if the browser restarts.
const hhmm = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const minute = 60_000

export function readSchedule(value, pack) {
  if (value === null) return null
  const { days, start, end, policyId } = value ?? {}
  if (!Array.isArray(days) || !days.length || days.length > 7 ||
      days.some(day => !Number.isInteger(day) || day < 0 || day > 6) || new Set(days).size !== days.length)
    throw new Error('Choose one or more starting days.')
  if (typeof start !== 'string' || typeof end !== 'string' || !hhmm.test(start) || !hhmm.test(end) || start === end)
    throw new Error('Choose different start and end times.')
  if (!pack.policies.some(policy => policy.id === policyId))
    throw new Error('The scheduled preset is unavailable. Choose another preset or turn off the schedule.')
  return { days: [...days].sort(), start, end, policyId }
}

function minutes(time) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export function scheduleWindow(schedule, now = Date.now()) {
  if (!schedule) return { active: false, next: null }
  const start = minutes(schedule.start)
  const end = minutes(schedule.end)
  const days = schedule.days
  const date = new Date(now)
  function matches() {
    const day = date.getDay()
    const time = date.getHours() * 60 + date.getMinutes()
    if (start < end) return days.includes(day) && time >= start && time < end
    return (days.includes(day) && time >= start) || (days.includes((day + 6) % 7) && time < end)
  }
  const active = matches()
  // Scan real minutes, not 24-hour day offsets. A daylight saving gap can
  // skip a boundary or an entire window, and a repeated hour can re-enter it.
  const limit = now + 15 * 24 * 60 * minute
  for (let next = now - now % minute + minute; next <= limit; next += minute) {
    date.setTime(next)
    if (matches() !== active) return { active, next }
  }
  throw new Error('Cannot calculate the next change. Check your device clock.')
}

export function scheduledState(base, schedule) {
  return { ...base, paused: false, resumeAt: null, activePolicyId: schedule.policyId,
    strictMode: false, enabledCategories: {} }
}
