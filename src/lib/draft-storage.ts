import { parseSettings, serializeSettings, STORAGE_KEY, type RulesSettings } from './rules-storage'

export type DraftStatus = 'saved' | 'unavailable' | 'conflict'

// Each tab owns its last observed version. Storage events can be delayed, so
// compare the actual stored value again immediately before every write.
export function openDraft(read: () => Pick<Storage, 'getItem' | 'setItem'>) {
  let previous: string | null | undefined
  try {
    previous = read().getItem(STORAGE_KEY)
  } catch {
    // An unreadable workspace cannot safely be treated as an empty workspace.
  }
  const settings = parseSettings(previous ?? null)
  return {
    settings,
    save(current: RulesSettings): DraftStatus {
      const next = serializeSettings(current)
      try {
        const store = read()
        const existing = store.getItem(STORAGE_KEY)
        if (existing !== next) {
          if (existing !== (previous ?? null)) return 'conflict'
          store.setItem(STORAGE_KEY, next)
        }
        previous = next
        return 'saved'
      } catch {
        return 'unavailable'
      }
    },
  }
}
