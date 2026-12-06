import { z } from 'zod'
import { createPolicyBackup, parsePolicyBackup } from './policy-backup'
import type { RulesSettings } from './rules-storage'

export class LibraryError extends Error {}

const storageKey = 'aegis.policy-library.v1'
export const libraryLimit = 10
const entriesSchema = z
  .array(
    z.object({
      id: z.uuid(),
      name: z.string().min(1).max(80),
      createdAt: z.iso.datetime({ offset: true }),
      backup: z.record(z.string(), z.unknown()),
    }),
  )
  .max(libraryLimit)
export type SavedPolicy = z.infer<typeof entriesSchema>[number]
export type LibraryChange =
  | { action: 'save'; name: string; requestId: string; backup: SavedPolicy['backup'] }
  | { action: 'delete'; id: string }

export function prepareSave(name: string, rules: RulesSettings): LibraryChange {
  const raw = createPolicyBackup(rules)
  // Never evict an older save for a new copy the importer cannot restore.
  parsePolicyBackup(raw)
  return { action: 'save', name: name.trim(), requestId: crypto.randomUUID(), backup: JSON.parse(raw) }
}

function updateBrowserLibrary(change?: LibraryChange) {
  const entries = entriesSchema.parse(JSON.parse(localStorage.getItem(storageKey) ?? '[]'))
  if (!change) return entries
  const next =
    change.action === 'delete'
      ? entries.filter((entry) => entry.id !== change.id)
      : [
          {
            id: change.requestId,
            name: change.name,
            createdAt: new Date().toISOString(),
            backup: change.backup,
          },
          ...entries.filter((entry) => entry.id !== change.requestId),
        ].slice(0, libraryLimit)
  localStorage.setItem(storageKey, JSON.stringify(next))
  return next
}

const errors: Record<number, string> = {
  400: 'Review the policy name and settings, then try saving again.',
  401: 'Sign in again to open your account library.',
  413: 'This policy is too large to save. Reduce your exceptions and try again.',
  429: 'Too many requests. Please try again in a minute.',
}

export async function accessLibrary(token: string | null, signal: AbortSignal, change?: LibraryChange) {
  if (token === null) {
    try {
      // Serialize read-modify-write across dashboard tabs where supported.
      return navigator.locks
        ? await navigator.locks.request(storageKey, { signal }, () => updateBrowserLibrary(change))
        : updateBrowserLibrary(change)
    } catch {
      throw new LibraryError(
        'Browser storage is unavailable or full. Use Exports to download a settings file.',
      )
    }
  }
  const response = await fetch('/api/policy-history', {
    method: change ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(change && { 'Content-Type': 'application/json' }) },
    body: change ? JSON.stringify(change) : undefined,
    signal,
  })
  if (!response.ok)
    throw new LibraryError(
      errors[response.status] ?? 'Account storage is unavailable. Please try again.',
    )
  return entriesSchema.parse((await response.json()).entries)
}
