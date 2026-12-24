import { describe, expect, it } from 'vitest'
import {
  MAX_WEEK_BYTES,
  readWeekFile,
  validateWeek,
  writeWeekFile,
} from '../../extension/week-file.js'
import { scheduleWindow } from '../../extension/schedule.js'
import { rulePack } from './blocklists'
import { defaultSettings } from './rules-storage'
import { checkWeek } from './week-checks'
import {
  changes,
  createWeek,
  dayTrace,
  examples,
  initialHistory,
  weekEdit,
  weekStats,
} from './week'

const work = createWeek(examples['Work week'])
const raw = writeWeekFile(work, rulePack)
const doc = JSON.parse(raw)
describe('aegis-week v1', () => {
  it('round-trips the hours and excludes personal fields', () => {
    const mixed = {
      ...work,
      settings: { name: 'private' },
      windows: work.windows.map((w) => ({ ...w, sites: ['example.com'] })),
    }
    expect(writeWeekFile(mixed, rulePack)).toBe(raw)
    expect(readWeekFile(raw, rulePack)).toEqual(work)
    expect(raw).not.toMatch(/sites|private|example.com/)
  })
  it.each([
    null,
    {},
    work,
    { ...doc, private: 'example.com' },
    { ...doc, windows: [{ ...doc.windows[0], extra: 1 }] },
    { ...doc, rulePackVersion: 'old' },
    { ...doc, windows: [] },
    { ...doc, version: 0 },
    { ...doc, windows: Array(9).fill(doc.windows[0]) },
  ])('refuses unknown, empty or overfull documents %#', (input) => {
    expect(() => validateWeek(input, rulePack)).toThrow()
  })
  it('enforces a byte limit and rejects unreadable JSON', () => {
    expect(() => readWeekFile('é'.repeat(MAX_WEEK_BYTES / 2 + 1), rulePack)).toThrow('8 KB')
    expect(() => readWeekFile('{', rulePack)).toThrow('JSON')
  })
  it('spots overlaps split across the weekend', () => {
    const w = { ...doc.windows[0], days: [0], start: '23:00', end: '03:00' }
    expect(() =>
      validateWeek({ ...doc, windows: [w, { ...w, days: [1], start: '02:59' }] }, rulePack),
    ).toThrow(/Monday/)
  })
})
describe('weekly predictions', () => {
  it('shows real boundaries for overnight periods and empty gaps', () => {
    const eve = createWeek(examples.Evenings)
    expect(dayTrace(eve, 1, 22 * 60)).toEqual({ index: 0, until: '07:00 next day' })
    expect(dayTrace(eve, 2, 3 * 60)).toEqual({ index: 0, until: '07:00' })
    expect(dayTrace(eve, 2, 7 * 60)).toEqual({ index: -1, until: '21:00' })
    expect(dayTrace(work, 0, 22 * 60)).toEqual({ index: -1, until: 'Monday 08:00' })
    expect(dayTrace(createWeek([]), 0, 0)).toEqual({ index: -1, until: '' })
    expect(weekStats(eve).minutes).toBe(78 * 60)
    expect(weekStats(work).minutes).toBe(52 * 60)
  })
  it('agrees with the browser scheduler before and after every transition', () => {
    for (const windows of Object.values(examples)) {
      if (!windows.length) continue
      const plan = createWeek(windows)
      for (let day = 0; day < 7; day++)
        for (const hour of [0, 6, 7, 8, 12, 17, 21, 23]) {
          const time = new Date(2026, 0, 4 + day, hour)
          const result = scheduleWindow(plan, time.valueOf())
          expect(plan.windows[dayTrace(plan, day, hour * 60).index] ?? null).toEqual(result.current)
        }
      const events = changes(plan, new Date(2026, 0, 4).valueOf())
      expect(events).toHaveLength(4)
      expect(events[0].upcoming).toEqual(events[1].current)
    }
  })
  it('checks every preset against unchanged site goals and exceptions', () => {
    const draft = { ...defaultSettings(), mustWork: ['api.openai.com'] }
    const rows = checkWeek(work, draft)
    expect(rows[1].conflicts[0].host).toBe('api.openai.com')
    expect(rows[1].model.trace('cursor.com', 'browser').blocked).toBe(false)
    const fixed = checkWeek(work, { ...draft, allowDomains: ['api.openai.com'] })
    expect(fixed.every((r) => !r.conflicts.length)).toBe(true)
    expect(draft.allowDomains).toEqual([])
  })
  it('tracks the last 20 edits, discards redo after branching and resets separately', () => {
    let history = initialHistory()
    for (let i = 0; i < 30; i++) history = weekEdit(history, { plan: work, label: 'test' + i })
    expect(history.past).toHaveLength(20)
    const back = weekEdit(history, 'undo')
    expect(back.present.label).toBe('test28')
    expect(weekEdit(back, 'redo')).toEqual(history)
    expect(weekEdit(back, { plan: work, label: 'new' }).future).toHaveLength(0)
    expect(weekEdit(history, 'reset')).toEqual(initialHistory())
  })
})
