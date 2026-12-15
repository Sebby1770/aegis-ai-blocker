import { describe, expect, it } from 'vitest'
import { createPolicyBackup } from './policy-backup'
import { createRulesHistory, editRules, redoRules, undoRules } from './rules-history'
import { defaultSettings, serializeSettings, type RulesSettings } from './rules-storage'

describe('tab-local draft history', () => {
  it('undoes and redoes a complete replacement in one step without mutating either snapshot', () => {
    const original = defaultSettings()
    const imported: RulesSettings = {
      enabledCategories: { ...original.enabledCategories, chat: false },
      activePolicyId: 'focus',
      strictMode: true,
      exportFormat: 'hosts',
      allowDomains: ['safe.example'],
      blockDomains: ['blocked.example'],
      mustWork: ['sub.safe.example'],
      mustBlock: ['sub.blocked.example'],
    }
    const start = createRulesHistory(original)
    const edited = editRules(start, imported)
    const undone = undoRules(edited)
    expect(undone.present).toEqual(original)
    expect(undoRules(undone)).toBe(undone)
    const restored = redoRules(undone)
    expect(restored).toEqual(edited)
    expect(redoRules(restored)).toBe(restored)
    expect(start).toEqual(createRulesHistory(defaultSettings()))
  })

  it('records each independent preference, exception and check', () => {
    const start = createRulesHistory(defaultSettings())
    const categories = start.present.enabledCategories
    for (const change of [
      { enabledCategories: { ...categories, [Object.keys(categories)[0]]: false } },
      { activePolicyId: 'strict' },
      { strictMode: true },
      { exportFormat: 'plain' },
      { allowDomains: ['allow.example'] },
      { blockDomains: ['block.example'] },
      { mustWork: ['work.example'] },
      { mustBlock: ['avoid.example'] },
    ] satisfies Partial<RulesSettings>[]) {
      const edited = editRules(start, (draft) => ({ ...draft, ...change }))
      expect(edited.past).toEqual([start.present])
      expect(redoRules(undoRules(edited)).present).toEqual({ ...start.present, ...change })
    }
  })

  it('preserves redo on no-ops including normalized empty lists and reordered category keys', () => {
    const start = createRulesHistory(defaultSettings())
    const undone = undoRules(editRules(start, { ...start.present, strictMode: true }))
    const same = {
      ...defaultSettings(),
      enabledCategories: Object.fromEntries(Object.entries(start.present.enabledCategories).reverse()),
      mustWork: [],
      mustBlock: [],
    }
    expect(editRules(undone, (current) => current)).toBe(undone)
    expect(editRules(undone, same)).toBe(undone)
    expect(redoRules(undone).present.strictMode).toBe(true)
  })

  it('branches on a new edit after undo, keeping earlier edits intact', () => {
    const start = createRulesHistory(defaultSettings())
    const one = editRules(start, (current) => ({ ...current, strictMode: true }))
    const two = editRules(one, (current) => ({ ...current, exportFormat: 'safari' }))
    const branch = editRules(undoRules(two), (current) => ({ ...current, exportFormat: 'hosts' }))
    expect(redoRules(branch)).toBe(branch)
    expect(undoRules(branch).present).toEqual(one.present)
    expect(undoRules(undoRules(branch)).present).toEqual(start.present)
  })

  it('retains only the last 20 edits, including after undo and redo', () => {
    let history = createRulesHistory(defaultSettings())
    for (let i = 1; i <= 30; i++) {
      history = editRules(history, (current) => ({ ...current, mustWork: [i + '.example'] }))
    }
    expect(history.past).toHaveLength(20)
    for (let i = 0; i < 30; i++) history = undoRules(history)
    expect(history.present.mustWork).toEqual(['10.example'])
    expect(history.future).toHaveLength(20)
    for (let i = 0; i < 30; i++) history = redoRules(history)
    expect(history.present.mustWork).toEqual(['30.example'])
    expect(history.future).toHaveLength(0)
    expect(history.past).toHaveLength(20)
  })

  it('keeps prior and future private hosts out of persisted drafts, backups and fresh sessions', () => {
    const start = createRulesHistory({ ...defaultSettings(), mustBlock: ['past.example'] })
    const one = editRules(start, defaultSettings())
    const two = editRules(one, { ...defaultSettings(), mustWork: ['future.example'] })
    const current = undoRules(two)
    expect(serializeSettings(current.present)).toEqual(serializeSettings(defaultSettings()))
    expect(createPolicyBackup(current.present)).not.toMatch(/past|future|example/)
    const reset = createRulesHistory(defaultSettings())
    expect(undoRules(reset)).toBe(reset)
    expect(redoRules(reset)).toBe(reset)
  })
})
