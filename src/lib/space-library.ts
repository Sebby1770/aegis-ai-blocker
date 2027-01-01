import { z } from 'zod'
import type { SpaceDocument } from '../../extension/space-file.js'
import { libraryKey, spaceKey } from './workspace'
import { parseSpace, writeSpace, type Space } from './space'
import { sharingCopy } from './impact'

const slot = z.int().min(1).max(6)
const revision = z.int().positive()
const updatedAt = z.iso.datetime({ offset: true })
const meta = z.strictObject({
  slot,
  revision,
  updatedAt,
  name: z.string().min(1).max(48).nullable(),
  pack: z.string().min(1).max(100).nullable(),
})
const list = z.strictObject({ slots: z.array(meta).max(6) })
const response = z.strictObject({
  slot,
  revision,
  updatedAt,
  document: z.nullable(z.record(z.string(), z.unknown())),
})
const selection = z
  .array(z.strictObject({ slot, base: z.int().min(1).max(2147483647) }))
  .min(1)
  .max(6)
  .refine((refs) => new Set(refs.map((ref) => ref.slot)).size === refs.length)
const comparison = z.strictObject({ records: z.array(response).min(1).max(6) })
type Compare = { action: 'compare'; refs: z.infer<typeof selection> }
type RecordEntry = z.infer<typeof response>
type Command = { slot: number; base: number } & (
  { action: 'open' | 'delete' } | { action: 'save'; document: SpaceDocument }
)
type Meta = z.infer<typeof meta>
export type SpaceLocation = 'browser' | 'temporary' | 'account'
export type SpaceSlot = Pick<Meta, 'slot' | 'revision' | 'name' | 'pack'> & {
  updatedAt: string | null
}
const conflict = 'Another tab or device changed this space. Refresh your list before continuing.'
const unavailable = 'Could not confirm this change. Refresh the list to check the latest version.'
const compareError = 'Could not load the selected spaces together. Refresh your list and try again.'
let temporary: RecordEntry[] = []
export function clearTemporarySpaces() {
  temporary = []
}

export function saveCommand(
  target: SpaceSlot,
  space: Space,
  name: string,
  account: boolean,
): Command {
  const raw = writeSpace(name, account ? sharingCopy(space.settings) : space.settings, space.plan)
  return { slot: target.slot, base: target.revision, action: 'save', document: JSON.parse(raw) }
}

function checkSlots<T extends { slot: number }>(items: T[]) {
  if (new Set(items.map((i) => i.slot)).size !== items.length) throw Error(unavailable)
  return items
}
function local(volatile: boolean, command?: Command | Compare) {
  let entries: RecordEntry[]
  try {
    entries = volatile
      ? temporary
      : checkSlots(
          z
            .array(response)
            .max(6)
            .parse(JSON.parse(localStorage.getItem(spaceKey) ?? '[]')),
        )
  } catch {
    throw Error('Cannot read saved spaces. Your copies have been left untouched.')
  }
  if (!command)
    return {
      slots: entries.map(({ slot, revision, updatedAt, document }) => ({
        slot,
        revision,
        updatedAt,
        name: (document?.name as string) ?? null,
        pack:
          (document?.policy as { rulePackVersion: string } | undefined)?.rulePackVersion ?? null,
      })),
    }
  if (command.action === 'compare') {
    // One storage read or temporary array snapshot, with no per-slot awaits.
    const records = command.refs.map(({ slot, base }) => {
      const saved = entries.find((entry) => entry.slot === slot)
      if (!saved?.document || saved.revision !== base) throw Error(conflict)
      return saved
    })
    return { records }
  }
  const current = entries.find((e) => e.slot === command.slot)
  if ((current?.revision ?? 0) !== command.base) throw Error(conflict)
  if (command.action === 'open') {
    if (!current?.document) throw Error(conflict)
    return current
  }
  if (command.action === 'delete' && !current?.document) throw Error(conflict)
  const record = {
    slot: command.slot,
    revision: command.base + 1,
    updatedAt: new Date().toISOString(),
    document: command.action === 'save' ? command.document : null,
  }
  const next = [...entries.filter((e) => e.slot !== command.slot), record]
  if (volatile) temporary = next
  else {
    try {
      localStorage.setItem(spaceKey, JSON.stringify(next))
    } catch {
      throw Error('Browser storage is full or unavailable. Download the space as a file instead.')
    }
  }
  return record
}
async function request(
  location: SpaceLocation,
  token: string | undefined,
  signal: AbortSignal,
  command?: Command | Compare,
): Promise<unknown> {
  if (location !== 'account') {
    const run = () => local(location === 'temporary', command)
    if (location === 'browser' && navigator.locks)
      return navigator.locks.request(libraryKey, { signal }, run)
    return run()
  }
  if (!token) throw Error('Sign in again to use account spaces.')
  const problem = command?.action === 'compare' ? compareError : unavailable
  let result: Response
  try {
    result = await fetch('/api/spaces', {
      signal,
      cache: 'no-store',
      method: command ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        ...(command && { 'Content-Type': 'application/json' }),
      },
      body: command ? JSON.stringify(command) : undefined,
    })
  } catch {
    throw Error(problem)
  }
  if (result.status === 409) throw Error(conflict)
  if (result.status === 401) throw Error('Sign in again to use account spaces.')
  if (result.status === 429) throw Error('Too many requests. Try again in a minute.')
  if (!result.ok) throw Error(problem)
  try {
    return await result.json()
  } catch {
    throw Error(problem)
  }
}

export async function loadShelf(
  location: SpaceLocation,
  token: string | undefined,
  signal: AbortSignal,
): Promise<SpaceSlot[]> {
  const result = list.safeParse(await request(location, token, signal))
  if (!result.success) throw Error(unavailable)
  const slots = checkSlots(result.data.slots)
  return Array.from(
    { length: 6 },
    (_, i) =>
      slots.find((s) => s.slot === i + 1) ?? {
        slot: i + 1,
        revision: 0,
        name: null,
        pack: null,
        updatedAt: null,
      },
  )
}

function readCopy(location: SpaceLocation, document: RecordEntry['document']) {
  const space = parseSpace(JSON.stringify(document))
  if (
    location === 'account' &&
    ('mustWork' in space.settings || 'mustBlock' in space.settings)
  )
    throw Error('Account copies cannot include private site checks.')
  return space
}

export async function compareShelf(
  location: SpaceLocation,
  token: string | undefined,
  signal: AbortSignal,
  refs: { slot: number; base: number }[],
): Promise<{ slot: number; space: Space }[]> {
  signal.throwIfAborted()
  // Parse into a fresh array so callers cannot add site names or change
  // a selected revision while an account request or browser lock is pending.
  const selected = selection.safeParse(refs)
  if (!selected.success) throw Error('Choose one to six different saved spaces.')
  const snapshot = await request(location, token, signal, {
    action: 'compare',
    refs: selected.data,
  })
  signal.throwIfAborted()
  const result = comparison.safeParse(snapshot)
  if (!result.success || result.data.records.length !== selected.data.length)
    throw Error(compareError)
  return result.data.records.map((record, index) => {
    const { slot, base } = selected.data[index]
    if (record.slot !== slot || record.revision !== base || record.document === null)
      throw Error(conflict)
    return { slot, space: readCopy(location, record.document) }
  })
}

export async function changeShelf(
  location: SpaceLocation,
  token: string | undefined,
  signal: AbortSignal,
  command: Command,
) {
  const parsed = response.safeParse(await request(location, token, signal, command))
  if (!parsed.success) throw Error(unavailable)
  const data = parsed.data
  if (
    data.slot !== command.slot ||
    data.revision !== command.base + Number(command.action !== 'open')
  )
    throw Error(unavailable)
  if (command.action === 'delete') {
    if (data.document !== null) throw Error(unavailable)
    return
  }
  const space = readCopy(location, data.document)
  if (command.action === 'save') {
    // Database JSON can reorder object keys. Compare normalized settings and windows.
    if (!sameDocument(command.document, data.document)) throw Error(unavailable)
  }
  return space
}

function sameDocument(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(
      ([key, value]) =>
        Object.hasOwn(b, key) && sameDocument(value, (b as Record<string, unknown>)[key]),
    )
  )
}
