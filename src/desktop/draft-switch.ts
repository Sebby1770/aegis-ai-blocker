import { rulePack } from '../lib/blocklists'
import { catalog, compileImpact } from '../lib/impact'
import { type createRulesHistory, redoRules, undoRules } from '../lib/rules-history'
import type { RulesSettings } from '../lib/rules-storage'
import { compareDesktopRules, desktopDomains, desktopPolicyName } from './desktop-rules'
import { sameDraft, type DesktopCopy } from './desktop-library'
import {
  readDesktopBackup,
  previewDesktopBackup,
  MAX_DESKTOP_ENTRIES,
} from './import-policy'
import { chooseDesktopPreset, desktopPolicies } from './setup'

export type History = ReturnType<typeof createRulesHistory>
export type Panel = 'Presets' | 'Saved' | 'History'

export type Choice = {
  label: string
  id: string
  settings: RulesSettings
  offset?: number
  warnings?: string[]
}

// Jump through the same steps as Undo or Redo so both stacks remain usable.
// A selection is relative to the revision that was reviewed.
export function moveToDraft(history: History, offset: number): History {
  if (
    !Number.isInteger(offset) ||
    offset < -history.past.length ||
    offset > history.future.length
  )
    return history
  let next = history
  for (let i = 0; i < Math.abs(offset); i++) {
    next = offset < 0 ? undoRules(next) : redoRules(next)
  }
  return next
}

export function draftChoices(panel: Panel, history: History, copies: DesktopCopy[]) {
  const base = history.present
  if (panel === 'Presets') {
    return desktopPolicies.map(({ id, name }): Choice => ({
      id,
      label: name,
      settings: chooseDesktopPreset(base, id),
    }))
  }
  if (panel === 'History') {
    // Most recent undo and redo destinations come first in each direction.
    const revisions = (entries: readonly RulesSettings[], direction: number) =>
      [...entries].reverse().map((settings, index): Choice => {
        const offset = direction * (index + 1)
        return {
          id: String(offset),
          offset,
          label: desktopPolicyName(settings),
          settings,
        }
      })
    return [...revisions(history.past, -1), ...revisions(history.future, 1)]
  }
  return copies.map((copy): Choice | null => {
    try {
      const backup = readDesktopBackup(copy.backup)
      // Match Library's merge behavior, including any conflicting requirements.
      return {
        id: copy.id,
        label: copy.name,
        settings: previewDesktopBackup(base, backup).settings,
        warnings: backup.warnings,
      }
    } catch {
      return null
    }
  })
}

export function changeSummary(current: RulesSettings, next: RulesSettings) {
  const model = compileImpact(next)
  const names = compareDesktopRules(desktopDomains(current), [...model.desktop])
  const added = new Set(names.added)
  const risks = Array.from(
    new Set(
      catalog
        .filter((site) => site.risk === 'high' && added.has(site.host))
        .map((site) => site.service),
    ),
  )
  const checks = model.check('desktop')
  const categories = (draft: RulesSettings) =>
    rulePack.categories
      .filter(({ id }) => draft.enabledCategories[id])
      .map(({ name }) => name)
  const changed = (label: string, previous: string[] = [], selected: string[] = []) => {
    const { added, removed } = compareDesktopRules(previous, selected)
    return { label, added, removed }
  }
  return {
    entries: model.desktop.size,
    overLimit: model.desktop.size > MAX_DESKTOP_ENTRIES,
    names,
    risks,
    checks,
    conflicts: checks.filter((check) => check.verdict !== 'pass'),
    unchanged: sameDraft(current, next),
    groups: [
      changed('Blocked categories', categories(current), categories(next)),
      changed('Allow exceptions', current.allowDomains, next.allowDomains),
      changed('Extra blocks', current.blockDomains, next.blockDomains),
      changed('Must work', current.mustWork, next.mustWork),
      changed('Must stay blocked', current.mustBlock, next.mustBlock),
    ].filter((group) => group.added.length || group.removed.length),
  }
}
