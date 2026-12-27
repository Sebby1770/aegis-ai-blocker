import { describe, expect, it } from 'vitest'
import { createWeek, dayTrace, dayOrder, weekStats } from '../lib/week'
import { starters } from '../lib/space-preview'
import { createRulesHistory, editRules, undoRules, redoRules } from '../lib/rules-history'
import { defaultSettings } from '../lib/rules-storage'
import { parseSpace, writeSpace } from '../lib/space'
import {
  browserCoverage,
  desktopSpacePolicies,
  previewPoint,
  spaceExample,
} from './desktop-space'
import { compareDesktopRules, desktopDomains } from './desktop-rules'

const current = {
  ...defaultSettings(),
  blockDomains: ['local.example'],
  allowDomains: ['local-alias.example'],
  mustWork: ['local-alias.example', 'www.local-alias.example'],
  mustBlock: ['local.example'],
}
const studio = spaceExample(0)
const serialize = () => writeSpace(studio.name, studio.settings, studio.plan)
const all = [...dayOrder]
const strict = { policyId: 'strict-no-ai', days: all }
const focus = { policyId: 'focus', days: all }

describe('desktop Space preview', () => {
  it('previews every starter window at a real local minute and returns to normal hours', () => {
    for (const [index, starter] of starters.entries()) {
      const example = spaceExample(index)
      const space = parseSpace(writeSpace(example.name, example.settings, example.plan))
      expect(space.name).toBe(starter.name)
      const rows = desktopSpacePolicies(space, defaultSettings())
      expect(rows).toHaveLength(starter.windows.length + 1)
      for (const row of rows) {
        const { day, minute } = previewPoint(space.plan, row.index)!
        expect(dayTrace(space.plan, day, minute).index).toBe(row.index)
        expect([...row.model.desktop]).toEqual(desktopDomains(row.settings))
        expect(row.problem).toBe('')
      }
    }
  })
  it('supports a plain policy when the optional schedule is absent', () => {
    const file = writeSpace('Home', current, createWeek([]))
    expect(JSON.parse(file).week).toBeNull()
    const space = parseSpace(file)
    const rows = desktopSpacePolicies(space, current)
    expect(rows).toHaveLength(1)
    expect(rows[0].index).toBe(-1)
    expect(rows[0].settings).toEqual(current)
    expect(rows[0].conflicts).toEqual([])
    expect(previewPoint(space.plan, 0)).toBeNull()
  })
  it('includes both sides of the weekend, exact minute gaps and a full week', () => {
    const night = createWeek([{ ...strict, days: [0], start: '21:00', end: '01:00' }])
    expect(previewPoint(night, 0)).toEqual({ day: 1, minute: 0 })
    expect(previewPoint(night, -1)).toEqual({ day: 1, minute: 60 })
    const full = createWeek([
      { ...strict, start: '00:00', end: '12:00' },
      { ...focus, start: '12:00', end: '00:00' },
    ])
    expect(previewPoint(full, -1)).toBeNull()
    expect(weekStats(full).minutes).toBe(7 * 1440)
    const gap = createWeek([full.windows[0], { ...full.windows[1], start: '12:01' }])
    expect(previewPoint(gap, -1)).toEqual({ day: 1, minute: 720 })
    expect(previewPoint(gap, 1)).toEqual({ day: 1, minute: 721 })
  })
  it('reports browser inheritance separately from exact entries and www aliases', () => {
    const rows = desktopSpacePolicies(parseSpace(serialize()), defaultSettings())
    const mon = rows[dayTrace(studio.plan, 1, 600).index + 1]
    const sat = rows[dayTrace(studio.plan, 6, 600).index + 1]
    expect(mon.model.desktop.has('cursor.com')).toBe(false)
    expect(sat.model.desktop.has('cursor.com')).toBe(true)
    expect(mon.model.trace('api.openai.com', 'browser').blocked).toBe(true)
    expect(mon.model.trace('api.openai.com', 'desktop').blocked).toBe(false)
    expect(mon.model.trace('www.openai.com', 'desktop').reason).toContain('www alias')
  })
  it('weights exact browser minutes, including overnight, normal and duplicate presets', () => {
    const rows = desktopSpacePolicies(studio, defaultSettings())
    // The two Strict windows occupy 12 hours every night and 4 on each weekend day.
    expect(browserCoverage(studio.plan, rows, 'cursor.com')).toEqual({
      blocked: 92 * 60,
      open: 76 * 60,
    })
    const plan = createWeek([{ ...strict, start: '22:01', end: '00:01' }])
    const example = { ...studio, plan }
    expect(
      browserCoverage(plan, desktopSpacePolicies(example, current), 'cursor.com'),
    ).toEqual({ blocked: 840, open: 9240 })
    const inverse = {
      ...studio,
      settings: defaultSettings(),
      plan: createWeek([{ ...focus, start: '23:59', end: '00:00' }]),
    }
    expect(
      browserCoverage(inverse.plan, desktopSpacePolicies(inverse, current), 'cursor.com'),
    ).toEqual({ blocked: 10073, open: 7 })
    const exempt = {
      ...studio,
      settings: { ...studio.settings, allowDomains: ['cursor.com'] },
    }
    expect(
      browserCoverage(exempt.plan, desktopSpacePolicies(exempt, current), 'cursor.com')
        .blocked,
    ).toBe(0)
  })
  it('retains exact local requirements and all exceptions from the Space for every policy', () => {
    const file = writeSpace(
      'Lab',
      {
        ...studio.settings,
        allowDomains: ['claude.ai'],
        blockDomains: ['lab.example'],
        mustWork: ['www.local-alias.example', 'claude.ai'],
        mustBlock: ['lab.example', 'local-alias.example'],
      },
      studio.plan,
    )
    const space = parseSpace(file)
    const before = JSON.stringify([space, current])
    for (const row of desktopSpacePolicies(space, current)) {
      expect(row.settings).toMatchObject({
        allowDomains: ['claude.ai'],
        blockDomains: ['lab.example'],
        mustWork: [...current.mustWork, 'claude.ai'],
        mustBlock: [...current.mustBlock, 'lab.example', 'local-alias.example'],
      })
      expect(row.conflicts.map((c) => c.host)).toEqual([
        'local.example',
        'local-alias.example',
      ])
      expect(row.model.desktop.has('www.lab.example')).toBe(true)
      expect(row.model.desktop.has('claude.ai')).toBe(false)
      const diff = compareDesktopRules(desktopDomains(current), [...row.model.desktop])
      expect(diff.removed).toContain('local.example')
      expect(diff.added).toContain('lab.example')
    }
    expect(JSON.stringify([space, current])).toBe(before)
  })
  it('copies the chosen policy as one reversible edit without carrying schedule metadata', () => {
    const file = parseSpace(serialize())
    const settings = desktopSpacePolicies(file, current)[1].settings
    const changed = editRules(createRulesHistory(current), settings)
    expect(changed.present.activePolicyId).toEqual('focus')
    expect(changed.present).not.toHaveProperty('plan')
    expect(changed.present).not.toHaveProperty('name')
    expect(undoRules(changed).present).toEqual(current)
    expect(redoRules(undoRules(changed)).present).toEqual(settings)
  })
  it('flags an oversized merged draft instead of discarding existing site checks', () => {
    const local = {
      ...defaultSettings(),
      mustWork: Array.from({ length: 2000 }, (_, i) => 'h' + i + '.example'),
    }
    const [row] = desktopSpacePolicies({ ...studio, plan: createWeek([]) }, local)
    expect(row.settings.mustWork).toHaveLength(2001)
    expect(row.problem).toMatch(/transfer limits/)
  })
})
