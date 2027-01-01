import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { calendarEvent, findTime } from './time-finder.js'
import { weekSegments } from './schedule.js'

const minute = 60_000
const monday = new Date(2027, 0, 4).getTime()
const hours = (n: number) => n * 60 * minute
const options = { windows: [], matches: [true], minutes: 60, now: monday }
const evening = { days: [1], start: '23:30', end: '00:30', policyId: 'focus' }
const morning = { ...evening, days: [2], start: '00:30', end: '02:00' }

describe('Finding actual uninterrupted minutes', () => {
  it('never offers the past, including the rest of a partial minute', () => {
    const result = findTime({ ...options, now: monday + 1 })
    expect(result.start).toBe(monday + minute)
    expect(result.slots).toHaveLength(7)
    expect(result.slots[0].end).toBe(monday + minute + hours(1))
    expect(result.days[0].minutes).toBe(1439)
    expect(result.days[6].end).toBe(result.end)
    expect(result.ranges).toEqual([{ start: result.start, end: result.end }])
  })

  it('accepts an exact fit across touching presets, but never crosses a one-minute gap', () => {
    const plan = { ...options, windows: [evening, morning], matches: [false, true, true], minutes: 150 }
    const expected = { start: monday + hours(23.5), end: monday + hours(26), until: monday + hours(26) }
    expect(findTime(plan).slots).toEqual([expected])
    const broken = findTime({ ...plan, windows: [evening, { ...morning, start: '00:31' }] })
    expect(broken.longest).toBe(89)
    expect(broken.slots).toEqual([])
    expect(broken.ranges).toHaveLength(2)
  })

  it('clips the first and last overnight range at the search bounds', () => {
    const week = findTime({ ...options, hours: [22 * 60, 120] })
    expect(week.days.every(d => d.minutes === 240)).toBe(true)
    expect(week.longest).toBe(240)
    expect(week.slots).toHaveLength(14)
    expect(week.slots[0].until).toBe(monday + hours(2))
    expect(week.slots.at(-1)!.until).toBe(week.end)
    expect(week.days[0].segments.map(s => s.eligible)).toEqual([true, false, true])
    expect(findTime({ ...options, hours: [23 * 60, 0] }).days[0].minutes).toBe(60)
  })

  it('agrees with a direct minute-by-minute search for all start times', () => {
    const windows = [evening, morning, { ...evening, days: [0, 2, 3, 5, 6], start: '10:30', end: '16:44' }]
    const matches = [true, false, true, false]
    const result = findTime({ ...options, windows, minutes: 47, matches, hours: [990, 720] })
    const bands = weekSegments(windows)
    function allowed(at: number) {
      const date = new Date(at)
      const m = 60 * date.getHours() + date.getMinutes()
      const active = bands[date.getDay()].find(s => s.start <= m && m < s.end)
      return (m >= 990 || m < 720) && matches[(active?.index ?? -1) + 1]
    }
    const mismatches: number[] = []
    for (let start = result.start; start < result.end; start += minute) {
      const end = start + 47 * minute
      let expected = end <= result.end
      for (let t = start; expected && t < end; t += minute) expected = allowed(t)
      if (result.ranges.some(s => s.start <= start && end <= s.end) !== expected) mismatches.push(start)
    }
    expect(mismatches).toEqual([])
  })

  it('counts elapsed minutes through missing and repeated hours', () => {
    const raw = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import {findTime} from './extension/time-finder.js'
      const check = (now, hours) => {
        const { days, slots } = findTime({ now, hours, windows: [], matches: [true], minutes: 60 })
        return [days[0].minutes, slots.filter(s=>s.start<days[0].end).map(s=>new Date(s.start).toISOString())]
      }
      console.log(JSON.stringify([
        check(new Date(2027, 2, 14).getTime(), [90,210]),
        check(new Date(2027, 10, 7).getTime(), [60,120]),
        check(new Date(2027, 10, 7).getTime(), [90,120])
      ]))
    `], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' })
    expect(JSON.parse(raw)).toEqual([
      [60, ['2027-03-14T06:30:00.000Z']],
      [120, ['2027-11-07T05:00:00.000Z']],
      [60, []],
    ])
  })

  it('distinguishes both starts in the repeated hour, including exact fits', () => {
    const raw = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { calendarEvent, choiceOffset, findTime } from './extension/time-finder.js'
      const { days, slots } = findTime({
        now: new Date(2027, 10, 7).getTime(), hours: [60, 90], windows: [], matches: [true], minutes: 30,
      })
      console.log(JSON.stringify(slots.slice(0, 3).map(({ start, end }, i) => [
        choiceOffset(days[i < 2 ? 0 : 1], start),
        calendarEvent(start, end).match(/DTSTART:([0-9TZ]+)/)[1],
      ])))
    `], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' })
    expect(JSON.parse(raw)).toEqual([
      [' UTC−4:00', '20271107T050000Z'],
      [' UTC−5:00', '20271107T060000Z'],
      ['', '20271108T060000Z'],
    ])
  })

  it('rejects incomplete forecasts and ambiguous inputs', () => {
    for (const minutes of [0, -1, 0.5, 1441, NaN]) expect(() => findTime({ ...options, minutes })).toThrow()
    expect(() => findTime({ ...options, matches: [] })).toThrow()
    expect(() => findTime({ ...options, hours: [120,120] })).toThrow()
    expect(() => findTime({ ...options, now: NaN })).toThrow()
  })

  it('exports a minimal calendar event using unambiguous instants and no website data', () => {
    const start = Date.UTC(2027, 10, 7, 5, 30)
    const event = calendarEvent(start, start + hours(1))
    const lines = event.split('\r\n')
    expect(lines).toContain('DTSTART:20271107T053000Z')
    expect(lines).toContain('DTEND:20271107T063000Z')
    expect(lines).toContain('CLASS:PRIVATE')
    expect(lines).toContain('SUMMARY:Focus time')
    expect(lines.at(-1)).toBe('')
    expect(event).not.toMatch(/URL:|DESCRIPTION:|LOCATION:|ATTENDEE:|ORGANIZER:/)
    expect(event).not.toBe(calendarEvent(start, start + hours(1)))
    expect(() => calendarEvent(start, start)).toThrow()
    expect(() => calendarEvent(start + 1, start + hours(1))).toThrow()
  })
})
