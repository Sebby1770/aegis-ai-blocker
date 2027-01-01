import { weekSegments } from './schedule.js'

const minute = 60_000
const dayMinutes = 1440

// Windows have already been validated by readSchedule. The caller tests a
// group of sites once per policy. No hostname is needed in the time search.
export function findTime({ windows, matches, minutes, now = Date.now(), hours = [0, dayMinutes] }) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > dayMinutes)
    throw Error('Choose a duration between 1 minute and 24 hours.')
  if (!Array.isArray(matches) || matches.length !== windows.length + 1 ||
      Array.from(matches).some(value => typeof value !== 'boolean'))
    throw Error('Check every policy in the week before looking for a time.')
  const [from, to] = hours
  if (hours.length !== 2 || !Number.isInteger(from) || from < 0 || from >= dayMinutes ||
      !Number.isInteger(to) || to < 0 || to > dayMinutes || from === to)
    throw Error('Choose a valid starting and ending time.')
  const today = new Date(now)
  const midnight = offset =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).getTime()
  const start = Math.ceil(now / minute) * minute
  const end = midnight(7)
  if (!Number.isFinite(now) || !Number.isFinite(end))
    throw Error('Check the clock on this device.')

  const lookup = new Uint8Array(7 * dayMinutes)
  weekSegments(windows).forEach((parts, day) => {
    for (const part of parts) {
      const offset = day * dayMinutes
      lookup.fill(part.index + 1, offset + part.start, offset + part.end)
    }
  })

  // Walk actual instants instead of assuming there are 1,440 minutes in a
  // local date. A skipped hour costs no time. A repeated hour counts twice.
  const clock = new Date(start)
  const ranges = []
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = { start: midnight(i), end: midnight(i + 1), minutes: 0, segments: [] }
    for (let at = Math.max(start, day.start); at < day.end; at += minute) {
      clock.setTime(at)
      const wall = clock.getHours() * 60 + clock.getMinutes()
      const row = lookup[clock.getDay() * dayMinutes + wall]
      const ok = matches[row]
      const eligible = from < to ? wall >= from && wall < to : wall >= from || wall < to
      const last = day.segments.at(-1)
      if (last?.row === row && last.eligible === eligible) last.end = at + minute
      else day.segments.push({ start: at, end: at + minute, row, eligible, ok })
      if (!ok || !eligible) continue
      day.minutes++
      // Keep adjacent matching windows and midnight crossings continuous.
      const range = ranges.at(-1)
      if (range?.end === at) range.end = at + minute
      else ranges.push({ start: at, end: at + minute })
    }
    return day
  })

  const slots = []
  let longest = 0
  for (const range of ranges) {
    longest = Math.max(longest, (range.end - range.start) / minute)
    for (const day of days) {
      const first = Math.max(day.start, range.start)
      const finish = first + minutes * minute
      if (first < day.end && finish <= range.end)
        slots.push({ start: first, end: finish, until: range.end })
    }
  }
  return { start, end, days, ranges, slots, longest }
}

export function timeOffset(ms) {
  const offset = -new Date(ms).getTimezoneOffset()
  return 'UTC' + (offset >= 0 ? '+' : '−') + Math.floor(Math.abs(offset) / 60) +
    ':' + String(Math.abs(offset) % 60).padStart(2, '0')
}

// Both occurrences of a repeated wall time need a label, including exact
// matches where there is no slider to display the selected start offset.
export function choiceOffset(day, start) {
  return day.end - day.start === dayMinutes * minute ? '' : ' ' + timeOffset(start)
}

// Use UTC for a single event. No policy, site, user text or location goes
// into the calendar. UTC disambiguates both occurrences of a repeated hour.
export function calendarEvent(start, end) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start % minute || end % minute || end <= start || end - start > dayMinutes * minute)
    throw Error('Choose a valid period for this event.')
  const utc = timestamp => new Date(timestamp).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Aegis//Time finder//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + crypto.randomUUID() + '@aegis.invalid',
    'DTSTAMP:' + utc(Date.now()),
    'DTSTART:' + utc(start),
    'DTEND:' + utc(end),
    'SUMMARY:Focus time',
    'CLASS:PRIVATE',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}
