import type { RulesSettings } from './rules-storage'

const historyLimit = 20

// Only the provider owns these stacks. Each immutable settings object can be
// shared with adjacent edits. Neither the stacks nor their contents go into
// the rules context, persisted settings, or a downloaded backup.
type RulesHistory = {
  past: readonly RulesSettings[]
  present: RulesSettings
  future: readonly RulesSettings[]
}

export function createRulesHistory(present: RulesSettings): RulesHistory {
  return { past: [], present, future: [] }
}

function sameList(a: string[] = [], b: string[] = []) {
  return a === b || (a.length === b.length && a.every((value, i) => value === b[i]))
}

export function sameSettings(a: RulesSettings, b: RulesSettings) {
  const keys = Object.keys(a.enabledCategories)
  return (
    a.activePolicyId === b.activePolicyId &&
    a.strictMode === b.strictMode &&
    a.exportFormat === b.exportFormat &&
    keys.length === Object.keys(b.enabledCategories).length &&
    keys.every((id) => a.enabledCategories[id] === b.enabledCategories[id]) &&
    sameList(a.allowDomains, b.allowDomains) &&
    sameList(a.blockDomains, b.blockDomains) &&
    sameList(a.mustWork, b.mustWork) &&
    sameList(a.mustBlock, b.mustBlock)
  )
}

export function editRules(
  history: RulesHistory,
  update: RulesSettings | ((current: RulesSettings) => RulesSettings),
): RulesHistory {
  const next = typeof update === 'function' ? update(history.present) : update
  if (next === history.present || sameSettings(next, history.present)) return history
  return {
    past: [...history.past, history.present].slice(-historyLimit),
    present: next,
    future: [],
  }
}

export function undoRules(history: RulesHistory): RulesHistory {
  const present = history.past.at(-1)
  if (!present) return history
  return {
    past: history.past.slice(0, -1),
    present,
    future: [...history.future, history.present],
  }
}

export function redoRules(history: RulesHistory): RulesHistory {
  const present = history.future.at(-1)
  if (!present) return history
  return {
    past: [...history.past, history.present],
    present,
    future: history.future.slice(0, -1),
  }
}
