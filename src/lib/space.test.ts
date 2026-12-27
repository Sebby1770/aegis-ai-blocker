import { describe, it, expect, vi, afterEach } from 'vitest'
import { createWeek, initialHistory } from './week'
import { defaultSettings } from './rules-storage'
import { parseSpace, writeSpace } from './space'
import {
  compileSpace,
  starterSpace,
  mergeGoals,
  compareWeek,
  catalogChanges,
} from './space-preview'
import { loadShelf, changeShelf, clearTemporarySpaces, saveCommand } from './space-library'
import { readSpaceFile, MAX_SPACE_BYTES } from '../../extension/space-file.js'
import pack from '../../extension/rules/pack.json'
import { spaceKey } from './workspace'

const draft = { name: 'Work', settings: defaultSettings(), plan: initialHistory().present.plan }
const studio = starterSpace(0, draft.settings)
const date = new Date('2026-12-27T00:00:00.000Z')
const raw = writeSpace('Studio', studio.settings, studio.plan, date)
const doc = JSON.parse(raw)
const { policy, week } = doc
const { settings } = policy
const sig = new AbortController().signal
afterEach(() => {
  vi.unstubAllGlobals()
  clearTemporarySpaces()
})

describe('v1 space files', () => {
  it('exports a minimal file consumable by Chromium with no unrelated state', () => {
    const expanded = { ...studio.settings, accessToken: 'private', routine: 'private' }
    const value = writeSpace('  Studio ', expanded, studio.plan, date)
    expect(value).toBe(raw)
    expect(readSpaceFile(value, pack)).toEqual(doc)
    expect(parseSpace(raw)).toEqual(studio)
    expect(JSON.parse(writeSpace('Only policy', studio.settings, createWeek([]))).week).toBeNull()
  })
  it.each([
    null,
    { ...doc, other: 'hidden' },
    { ...doc, name: ' ' },
    { ...doc, name: 'Studio\nWork' },
    { ...doc, name: 'x'.repeat(49) },
    { ...doc, version: 2 },
    { ...doc, week: { ...week, windows: [...week.windows, ...week.windows] } },
    { ...doc, week: { ...week, rulePackVersion: 'old' } },
    { ...doc, policy: { ...policy, createdAt: '2026-02-30T00:00:00Z' } },
    ...[
      { secret: 'token' },
      { exportFormat: 'zip' },
      { allowDomains: ['https://example.com/path'] },
      { mustWork: ['a.test'], mustBlock: ['a.test'] },
      { allowDomains: ['a.test'], blockDomains: ['a.test'] },
      { activePolicyId: 'school-exam' },
      { mustWork: Array.from({ length: 501 }, (_, i) => i + '.example') },
    ].map((patch) => ({ ...doc, policy: { ...policy, settings: { ...settings, ...patch } } })),
  ])('rejects untrusted fields, conflicts and altered formats %#', (value) => {
    expect(() => parseSpace(JSON.stringify(value))).toThrow()
  })
  it('enforces bytes and a valid JSON envelope', () => {
    expect(() => parseSpace('é'.repeat(MAX_SPACE_BYTES / 2 + 1))).toThrow('256 KB')
    expect(() => parseSpace('{')).toThrow('JSON')
  })
  it('retains local goals and rejects incompatible imports', () => {
    const copy = { ...studio, settings: { ...studio.settings, mustWork: ['a.test'] } }
    expect(mergeGoals(copy, { ...settings, mustWork: ['b.test'] }).settings.mustWork).toEqual([
      'b.test',
      'a.test',
    ])
    expect(() => mergeGoals(copy, { ...settings, mustBlock: ['a.test'] })).toThrow('conflicts')
    expect(() =>
      mergeGoals(copy, {
        ...settings,
        mustWork: Array.from({ length: 500 }, (_, i) => i + '.test'),
      }),
    ).toThrow('500')
  })
})
describe('weekly impact', () => {
  const a = compileSpace(draft),
    b = compileSpace(studio)
  it('explains both sides of Cursor’s net gain', () => {
    const change = compareWeek(a, b, 'cursor.com')
    expect(change.before).toBe(46 * 60)
    expect(change.after).toBe(76 * 60)
    expect(change.minutes.opens).toBe(33 * 60)
    expect(change.minutes.closes).toBe(3 * 60)
    expect(catalogChanges(a, b).some((item) => item.host === 'cursor.com')).toBe(true)
    expect(catalogChanges(a, a)).toEqual([])
  })
  it('handles one-minute shifts and Saturday into Sunday without hiding equal totals', () => {
    const w = studio.plan.windows[0]
    const sample = (start: string, end: string) =>
      compileSpace({ ...draft, plan: createWeek([{ ...w, days: [6], start, end }]) })
    const changed = compareWeek(sample('23:59', '00:01'), sample('00:01', '00:03'), 'cursor.com')
    expect(changed.minutes).toEqual({ opens: 2, closes: 2, allowed: 0, blocked: 10076 })
    expect(changed.days[0][0].end).toBe(1)
  })
  it('accounts for 10,080 minutes for every site across all example combinations', () => {
    const plans = [
      a,
      b,
      compileSpace(starterSpace(1, draft.settings)),
      compileSpace(starterSpace(2, draft.settings)),
    ]
    for (const old of plans)
      for (const next of plans)
        for (const host of ['api.openai.com', 'cursor.com', 'private.example']) {
          const result = compareWeek(old, next, host)
          expect(Object.values(result.minutes).reduce((x, y) => x + y)).toBe(10080)
          expect(result.after - result.before).toBe(result.minutes.opens - result.minutes.closes)
        }
  })
})
describe('saved spaces', () => {
  it('checks each revision, preserves deletion and resets temporary data', async () => {
    const blank = (await loadShelf('temporary', undefined, sig))[0]
    const save = saveCommand(blank, studio, 'Test', false)
    await changeShelf('temporary', undefined, sig, save)
    await expect(changeShelf('temporary', undefined, sig, save)).rejects.toThrow('Another tab')
    expect(
      (await changeShelf('temporary', undefined, sig, { action: 'open', slot: 1, base: 1 }))?.name,
    ).toBe('Test')
    await changeShelf('temporary', undefined, sig, { action: 'delete', slot: 1, base: 1 })
    await expect(changeShelf('temporary', undefined, sig, save)).rejects.toThrow('Another tab')
    expect((await loadShelf('temporary', undefined, sig))[0].revision).toBe(2)
    clearTemporarySpaces()
    expect((await loadShelf('temporary', undefined, sig))[0].revision).toBe(0)
  })
  it('excludes requirements from account saves, rejects partial results', async () => {
    const slot = (await loadShelf('temporary', undefined, sig))[0]
    const privateSpace = { ...studio, settings: { ...studio.settings, mustWork: ['private.test'] } }
    expect(JSON.stringify(saveCommand(slot, privateSpace, 'Local', false))).toContain(
      'private.test',
    )
    const change = saveCommand(slot, privateSpace, 'Cloud', true)
    expect(JSON.stringify(change)).not.toContain('private.test')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ slot: 1, revision: 1, document: doc, updatedAt: date.toISOString() }),
      ),
    )
    await expect(changeShelf('account', 'token', sig, change)).rejects.toThrow('confirm')
  })
  it('never overwrites an unreadable local collection', async () => {
    const setItem = vi.fn()
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === spaceKey ? '[broken]' : null),
      setItem,
    })
    await expect(loadShelf('browser', undefined, sig)).rejects.toThrow('untouched')
    expect(setItem).not.toHaveBeenCalled()
  })
})
