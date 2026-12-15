import { z } from 'zod'
import { rulePack } from '../lib/blocklists'
import { createPolicyBackup, MAX_BACKUP_BYTES } from '../lib/policy-backup'
import type { RulesSettings } from '../lib/rules-storage'
import { readDesktopBackup } from './import-policy'

export const desktopLibraryKey = 'aegis.desktop.library.v1'
export const copyLimit = 10
export const nameLimit = 60
const copySchema = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(nameLimit),
  backup: z.string().min(1).max(MAX_BACKUP_BYTES),
})
const librarySchema = z
  .array(copySchema)
  .max(copyLimit)
  .refine((copies) => new Set(copies.map((copy) => copy.id)).size === copies.length)
export type DesktopCopy = z.infer<typeof copySchema>

// Keep an unreadable library intact. Each backup is checked independently
// when opened so one incompatible copy doesn't strand the other drafts.
export function readCopies(storage: Pick<Storage, 'getItem'>): DesktopCopy[] {
  try {
    return librarySchema.parse(JSON.parse(storage.getItem(desktopLibraryKey) ?? '[]'))
  } catch {
    throw new Error('Could not open the local library. Saved data was left untouched.')
  }
}

export function exportDraft(settings: RulesSettings) {
  const raw = createPolicyBackup(settings)
  readDesktopBackup(raw)
  return raw
}

// A rule count can stay constant when two sites swap. Compare every saved
// preference, with hostname order and missing empty checks treated equally.
export function sameDraft(left: RulesSettings, right: RulesSettings) {
  const lists = ['allowDomains', 'blockDomains', 'mustWork', 'mustBlock'] as const
  return (
    left.activePolicyId === right.activePolicyId &&
    left.exportFormat === right.exportFormat &&
    left.strictMode === right.strictMode &&
    rulePack.categories.every(
      ({ id }) => left.enabledCategories[id] === right.enabledCategories[id],
    ) &&
    lists.every((key) => {
      const current = new Set(left[key])
      const values = right[key] ?? []
      return current.size === values.length && values.every((item) => current.has(item))
    })
  )
}

type Change =
  { action: 'save'; name: string; settings: RulesSettings } | { action: 'delete'; id: string }

export function updateCopies(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  change: Change,
) {
  const current = readCopies(storage)
  let next: DesktopCopy[]
  if (change.action === 'save') {
    const name = change.name.trim().normalize()
    if (!name || name.length > nameLimit) throw new Error('Enter a name up to 60 characters.')
    if (current.some((copy) => copy.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('A copy already uses this name. Choose a different name.')
    }
    if (current.length >= copyLimit) {
      throw new Error('The library is full. Delete a copy to make room.')
    }
    const copy = { id: crypto.randomUUID(), name, backup: exportDraft(change.settings) }
    next = [copy, ...current]
  } else {
    next = current.filter(({ id }) => id !== change.id)
  }
  try {
    if (next.length) storage.setItem(desktopLibraryKey, JSON.stringify(next))
    else storage.removeItem(desktopLibraryKey)
  } catch {
    throw new Error('Local storage is full or unavailable. No saved copies changed.')
  }
  return next
}
