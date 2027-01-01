import { describe, expect, it } from 'vitest'
import { timeGoals } from './time-goals.js'
// @ts-expect-error plain JavaScript in the browser extension
import { lastStart, policiesDuring, timeForecast } from './time-query.js'
import pack from './rules/pack.json'

const monday = (hour: number, minute = 0) => new Date(2027, 0, 4, hour, minute).getTime()
const strict = { activePolicyId: 'strict-no-ai' }
const focus = { activePolicyId: 'focus' }
const plan = { windows: [{ policyId: 'focus', days: [1], start: '09:00', end: '10:30' }] }
const any = [0, 1440]

describe('Time finder browser goals', () => {
  it('keeps exact hosts, normalizes aliases and drops paths and queries', () => {
    expect(timeGoals(' \nhttps://www.Example.test.:443/path?private=x\nwww.example.test\nexample.test', 'chatgpt.com')).toEqual([
      { host: 'www.example.test', blocked: false },
      { host: 'example.test', blocked: false },
      { host: 'chatgpt.com', blocked: true },
    ])
  })

  it('keeps the site list bounded without silently dropping any lines', () => {
    const sites = Array.from({ length: 20 }, (_, i) => 'site' + i + '.test').join('\n')
    expect(timeGoals('', sites)).toHaveLength(20)
    expect(() => timeGoals('extra.test', sites)).toThrow('20')
    expect(() => timeGoals('', '  ')).toThrow('Enter a site')
    expect(() => timeGoals('example.org', 'https://EXAMPLE.ORG/')).toThrow('both lists')
    expect(() => timeGoals('', 'example.test\nhttps://login@example.test/private')).toThrow('Check line 2')
  })

  it('uses the full scheduled policy and reports the rule behind inherited blocks', () => {
    const goals = timeGoals('cursor.com', 'sub.chatgpt.com')
    const week = timeForecast({ pack, base: strict, plan }, goals, 90, any, monday(8))
    expect(week.slots).toEqual([{ start: monday(9), end: monday(10, 30), until: monday(10, 30) }])
    expect(week.rows[0].ok).toBe(false)
    expect(week.rows[1].checks[1]).toMatchObject({ blocked: true, ok: true, match: 'chatgpt.com', inherited: true })
    expect(timeForecast({ pack, base: strict, plan }, goals, 91, any, monday(8)).slots).toEqual([])
  })

  it('keeps user exceptions through a policy change and explains both parts', () => {
    const base = { ...strict, allowDomains: ['api.openai.com'], blockDomains: ['extra.test'] }
    const goals = timeGoals('files.api.openai.com', 'child.extra.test')
    const week = timeForecast({ pack, base, plan }, goals, 60, any, monday(8, 30))
    expect(week.slots[0].start).toBe(monday(8, 30))
    const spans = policiesDuring(week, monday(8, 30), monday(9, 30))
    expect(spans).toHaveLength(2)
    expect(spans[0].end).toBe(spans[1].start)
    expect(spans[0].policy.checks[0].source).toBe('Allow exception')
    expect(spans[1].policy.checks[1].source).toBe('Custom block')
    expect(week.rows[0].ok).toBe(true)
    expect(week.rows[1].ok).toBe(true)
  })

  it('treats a window repeating the normal policy as one continuous period', () => {
    const week = timeForecast({ pack, base: focus, plan }, timeGoals('cursor.com', ''), 120, any, monday(8))
    expect(policiesDuring(week, monday(8), monday(10))).toHaveLength(1)
  })

  it('uses only enabled hours and caps late starts to the chosen date', () => {
    const week = timeForecast({ pack, base: focus, plan: null }, timeGoals('cursor.com', ''), 60, [1200, 480], monday(18))
    expect(week.rows).toHaveLength(1)
    expect(week.slots[0].start).toBe(monday(20))
    expect(lastStart(week.days[0], week.slots[0])).toBe(monday(23, 59))
    expect(lastStart(week.days[1], week.slots[1])).toBe(monday(31))
    expect(policiesDuring(week, monday(23), monday(25))).toHaveLength(1)
  })
})
