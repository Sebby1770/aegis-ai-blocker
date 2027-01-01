import { describe, expect, it } from 'vitest'
import { defaultSettings } from './rules-storage'
import { starterSpace } from './space-preview'
import { bestPartial, choicesForDay, latestStart, parseSearch, periodRows, prepareSearch, searchSpace } from './time-search'

const monday = new Date(2027, 0, 4, 8, 0).getTime()
const minute = 60_000
const session = {
  allow: 'cursor.com', block: 'chatgpt.com', length: '60',
  period: 'day' as const, from: '09:00', to: '17:00',
}
const example = starterSpace(0, defaultSettings())
const studio = prepareSearch(example)
const goals = parseSearch(session)

describe('Time finder search', () => {
  it('preserves exact www names, removes private URL components and rejects conflicting goals', () => {
    const query = parseSearch({
      ...session, allow: ' HTTPS://www.cursor.com/private?secret=yes\nwww.cursor.com\ncursor.com ',
    })
    expect(query.goals.map(g => g.host)).toEqual(['www.cursor.com', 'cursor.com', 'chatgpt.com'])
    expect(JSON.stringify(query)).not.toContain('secret')
    expect(() => parseSearch({ ...session, block: 'cursor.COM' })).toThrow(/both lists/)
  })

  it('returns exact start bounds and explains every applicable policy in a time period', () => {
    const result = searchSpace(studio, goals, monday)
    expect(result.longest).toBe(720)
    expect(result.slots[0]).toEqual({ start: monday, end: monday + 60 * minute, until: monday + 720 * minute })
    expect(latestStart(result, result.slots[0])).toBe(monday + 660 * minute)
    expect(choicesForDay(result, 5).map(s => new Date(s.start).getHours())).toEqual([8, 13])
    const rows = periodRows(result, monday + 30 * minute, monday + 90 * minute)
    expect(rows).toHaveLength(2)
    expect(rows[0].end).toBe(monday + 60 * minute)
    expect(rows[0].end).toBe(rows[1].start)
    expect(rows.every(r => r.checks.every(c => c.ok))).toBe(true)
    expect(periodRows(result, monday, monday + 60 * minute)).toHaveLength(1)
  })

  it('optionally accounts for exact installed desktop entries, without inferring subdomains', () => {
    const result = searchSpace(studio, goals, monday, new Set(['cursor.com']))
    expect(result.slots).toEqual([])
    expect(result.impossible).toEqual([{ host: 'cursor.com', blocked: false }])
    expect(result.rows[0].checks[0].reason).toContain('desktop')
    const www = parseSearch({ ...session, allow: 'www.cursor.com' })
    expect(searchSpace(studio, www, monday, new Set(['cursor.com'])).slots.length).toBeGreaterThan(0)
  })

  it('enforces a saved exception across scheduled presets and explains a policy that misses a goal', () => {
    const source = prepareSearch({ ...example, settings: { ...example.settings, allowDomains: ['chatgpt.com'] } })
    const result = searchSpace(source, goals, monday)
    expect(result.slots.length).toBe(0)
    expect(result.impossible[0].host).toBe('chatgpt.com')
    const closest = bestPartial(result)!
    expect(result.rows[closest.row].checks[1].reason).toContain('exception')
  })

  it('handles the midnight boundary for a custom search and validates editable input', () => {
    const query = parseSearch({ ...session, period: 'custom', from: '21:15', to: '00:15' })
    expect(query.hours).toEqual([1275, 15])
    for (const length of ['0', '', '1.2', '1e1', '1441'])
      expect(() => parseSearch({ ...session, length })).toThrow(/minutes/)
    for (const to of ['09:00', '24:59', ''])
      expect(() => parseSearch({ ...session, period: 'custom', to })).toThrow()
    expect(parseSearch({ ...session, period: 'any', length: '1440' }).hours).toEqual([0, 1440])
  })
})
