import { canonicalHost } from './hostname.js'
import { durations } from './session.js'

export const ROUTINE_LIMIT = 8
const damaged = 'Saved routines could not be read. You can still start a one-time session.'
const stale = 'Your routines changed. Review the latest list before saving.'
const key = name => name.normalize('NFKC').toLowerCase()

export function routineName(value) {
  if (typeof value !== 'string' || value.length > 36 || !value.trim() ||
      /[\p{Cc}\p{Cf}]/u.test(value) || /[:/\\@?#]/.test(value.normalize('NFKC'))) {
    throw new Error('Use a short name up to 36 characters without links or addresses.')
  }
  return value.trim().replace(/\s+/g, ' ').normalize('NFC')
}

// Stored entries are inert and may refer to a preset removed by a later
// catalog. Keep them editable and deletable without choosing a substitute.
function routine(raw) {
  const { name, minutes, policyId, domains } = raw ?? {}
  if (!durations.includes(minutes)) throw new Error('Choose a session length.')
  if (policyId !== null && (typeof policyId !== 'string' || !policyId || policyId.length > 60))
    throw new Error('Choose a preset.')
  if (!Array.isArray(domains) || domains.length > 20 || !policyId && !domains.length ||
      Array.from(domains).some(host => typeof host !== 'string' || canonicalHost(host) !== host))
    throw new Error('Check the extra sites before saving.')
  return { name: routineName(name), minutes, policyId, domains: [...new Set(domains)] }
}

export function readRoutines(raw) {
  if (raw === null) return { version: 1, revision: 0, items: [] }
  try {
    if (raw.version !== 1 || !Array.isArray(raw.items) || raw.items.length > ROUTINE_LIMIT ||
        !Number.isSafeInteger(raw.revision) || raw.revision < 0) throw new Error()
    const items = Array.from(raw.items, routine)
    if (new Set(items.map(item => key(item.name))).size !== items.length) throw new Error()
    return { version: 1, revision: raw.revision, items }
  } catch {
    throw new Error(damaged)
  }
}

export function editRoutines(stored, change, pack) {
  let library
  try {
    library = readRoutines(stored)
  } catch (error) {
    // Never silently throw away an unreadable library, even on a new save.
    if (change?.action === 'reset') return readRoutines(null)
    throw error
  }
  const { revision, items } = library
  if (revision !== change?.revision || revision >= Number.MAX_SAFE_INTEGER) throw new Error(stale)
  const index = items.findIndex(entry => entry.name === change.previous)
  if (change.action === 'delete') {
    if (index < 0) throw new Error(stale)
    items.splice(index, 1)
  } else if (change.action === 'save') {
    if (change.previous !== null && index < 0) throw new Error(stale)
    if (index < 0 && items.length >= ROUTINE_LIMIT) throw new Error('Remove a routine before adding another.')
    const entry = routine(change.entry)
    if (entry.policyId !== null && !pack.policies.some(policy => policy.id === entry.policyId))
      throw new Error('That preset is unavailable. Choose another preset.')
    if (items.some((other, i) => i !== index && key(other.name) === key(entry.name)))
      throw new Error('This routine name is taken. Choose another name.')
    if (index < 0) items.push(entry)
    else items[index] = entry
  } else throw new Error('Unknown routine change.')
  return { version: 1, revision: revision + 1, items }
}
