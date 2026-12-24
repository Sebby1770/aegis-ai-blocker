import { describe, expect, it } from 'vitest'
import { createRulesHistory, editRules, undoRules } from '../lib/rules-history'
import { defaultSettings } from '../lib/rules-storage'
import { createPolicyBackup } from '../lib/policy-backup'
import { chooseDesktopPreset } from './setup'
import { desktopDomains } from './desktop-rules'
import { changeSummary, draftChoices, moveToDraft } from './draft-switch'

const base = {
  ...defaultSettings(),
  mustWork: ['work.example'],
  mustBlock: ['other.example'],
  allowDomains: ['work.example'],
  blockDomains: ['other.example'],
}
const focus = chooseDesktopPreset(base, 'focus')
const first = createRulesHistory(base)

describe('desktop draft switching', () => {
  it('preserves personal exceptions and exact checks in all eight presets', () => {
    const options = draftChoices('Presets', first, [])
    expect(options).toHaveLength(8)
    for (const option of options) {
      expect(option?.settings).toMatchObject({
        mustWork: base.mustWork,
        mustBlock: base.mustBlock,
        allowDomains: base.allowDomains,
        blockDomains: base.blockDomains,
      })
      expect(changeSummary(base, option!.settings).conflicts).toHaveLength(0)
    }
    expect(options.find((option) => option?.id === 'focus')?.settings).toEqual(focus)
    expect(changeSummary(base, base).unchanged).toBe(true)
  })

  it('merges library checks, exposes conflicts, and isolates unreadable copies', () => {
    const copy = {
      ...focus,
      mustWork: ['other.example'],
      blockDomains: ['another.example'],
    }
    const item = { id: 'b', name: 'Mine', backup: createPolicyBackup(copy) }
    const choices = draftChoices('Saved', first, [
      { ...item, id: 'a', backup: 'broken' },
      item,
    ])
    expect(choices[0]).toBeNull()
    const next = choices[1]!.settings
    expect(next.mustWork).toEqual(['work.example', 'other.example'])
    expect(next.mustBlock).toEqual(['other.example'])
    expect(changeSummary(base, next).conflicts).toMatchObject([
      { kind: 'mustBlock', host: 'other.example' },
    ])
    expect(base.blockDomains).toEqual(['other.example'])
  })

  it('compares actual names and goal changes even when counts are identical', () => {
    const swapped = { ...base, blockDomains: ['new.example'], mustBlock: ['new.example'] }
    const { names, entries, groups, unchanged } = changeSummary(base, swapped)
    expect(entries).toBe(desktopDomains(base).length)
    expect(unchanged).toBe(false)
    expect(names.added).toEqual(['new.example', 'www.new.example'])
    expect(names.removed).toEqual(['other.example', 'www.other.example'])
    expect(groups).toEqual(
      ['Extra blocks', 'Must stay blocked'].map((label) => ({
        label,
        added: ['new.example'],
        removed: ['other.example'],
      })),
    )
    expect(changeSummary(base, { ...base, mustWork: [] }).groups).toEqual([
      { label: 'Must work', added: [], removed: base.mustWork },
    ])
  })

  it('shows risk for new shared names and distinguishes labels with identical rules', () => {
    const strict = chooseDesktopPreset(base, 'strict-no-ai')
    expect(changeSummary(chooseDesktopPreset(base, 'workplace'), strict).risks).toContain(
      'Microsoft Copilot',
    )
    const school = chooseDesktopPreset(base, 'school-exam')
    const summary = changeSummary(strict, school)
    expect(summary.names).toMatchObject({ added: [], removed: [] })
    expect(summary.unchanged).toBe(false)
    expect(summary.risks).toEqual([])
  })

  it('jumps through undo and redo without discarding the middle edits or creating any new ones', () => {
    const end = editRules(
      editRules(editRules(first, focus), {
        ...focus,
        mustWork: ['changed.example'],
      }),
      { ...focus, strictMode: true },
    )
    const middle = undoRules(end)
    const choices = draftChoices('History', middle, [])
    expect(choices.map((item) => item?.offset)).toEqual([-1, -2, 1])
    for (const choice of choices) {
      expect(moveToDraft(middle, choice!.offset!).present).toBe(choice!.settings)
    }
    const start = moveToDraft(middle, -2)
    expect(start.present).toBe(base)
    expect(moveToDraft(start, 3)).toEqual(end)
    expect(editRules(start, focus).future).toEqual([])
    for (const offset of [-3, 2, 0.5, NaN, Infinity, 0]) {
      expect(moveToDraft(middle, offset)).toBe(middle)
    }
  })

  it('keeps the latest 20 edits and clears only the window history', () => {
    let working = first
    for (let i = 0; i < 25; i++)
      working = editRules(working, { ...base, mustWork: [i + '.example'] })
    expect(draftChoices('History', working, [])).toHaveLength(20)
    expect(moveToDraft(working, -20).present.mustWork).toEqual(['4.example'])
    const fresh = createRulesHistory(working.present)
    expect(fresh.present).toBe(working.present)
    expect(draftChoices('History', fresh, [])).toEqual([])
  })
})
