import { afterEach, expect, it, vi } from 'vitest'
import { defaultSettings } from './rules-storage'
import { writeSpace } from './space'
import {
  changeShelf,
  clearTemporarySpaces,
  compareShelf,
  loadShelf,
  saveCommand,
} from './space-library'
import { starterSpace } from './space-preview'
import { spaceKey } from './workspace'

const signal = new AbortController().signal
const studio = starterSpace(0, { ...defaultSettings(), allowDomains: ['private.example'] })
const updatedAt = '2027-01-01T02:00:00.000Z'
const document = JSON.parse(writeSpace(studio.name, studio.settings, studio.plan, new Date(updatedAt)))
const records = Array.from({ length: 6 }, (_, i) => ({
  slot: 6 - i,
  revision: i + 1,
  updatedAt,
  document: { ...document, name: 'Space ' + (6 - i) },
}))
const refs = records.map(({ slot, revision }) => ({ slot, base: revision }))

afterEach(() => {
  clearTemporarySpaces()
  vi.unstubAllGlobals()
})

it('reads all six browser copies once under one lock without writing anything', async () => {
  const getItem = vi.fn().mockReturnValueOnce(JSON.stringify(records))
  const setItem = vi.fn()
  const lock = vi.fn(async (_key, _opts, run) => run())
  vi.stubGlobal('navigator', { locks: { request: lock } })
  vi.stubGlobal('localStorage', { getItem, setItem })
  const selected = await compareShelf('browser', undefined, signal, [...refs].reverse())
  expect(selected.map(({ space }) => space.name)).toEqual([
    'Space 1', 'Space 2', 'Space 3', 'Space 4', 'Space 5', 'Space 6',
  ])
  expect(lock).toHaveBeenCalledOnce()
  expect(getItem).toHaveBeenCalledExactlyOnceWith(spaceKey)
  expect(setItem).not.toHaveBeenCalled()
})

it('keeps temporary checks local, returns independent copies and rejects stale revisions', async () => {
  const network = vi.fn()
  vi.stubGlobal('fetch', network)
  const slots = await loadShelf('temporary', undefined, signal)
  const privateCopy = {
    ...studio,
    settings: { ...studio.settings, mustWork: ['private.example'] },
  }
  const write = (slot: number) =>
    changeShelf('temporary', undefined, signal, saveCommand(slots[slot - 1], privateCopy, 'Study', false))
  await write(1)
  await write(2)
  const read = () => compareShelf('temporary', undefined, signal, [
    { slot: 1, base: 1 }, { slot: 2, base: 1 },
  ])
  const selected = await read()
  expect(selected[0].space.settings.mustWork).toEqual(['private.example'])
  selected[0].space.settings.mustWork?.pop()
  expect((await read())[0].space.settings.mustWork).toEqual(['private.example'])
  await changeShelf('temporary', undefined, signal, { action: 'delete', slot: 2, base: 1 })
  await expect(read()).rejects.toThrow('Another tab')
  await expect(compareShelf('temporary', undefined, signal, [{ slot: 2, base: 2 }])).rejects.toThrow(
    'Another tab',
  )
  expect(network).not.toHaveBeenCalled()
})

it('sends only the selected slot and revision pairs, excluding all site and search data', async () => {
  const network = vi.fn().mockResolvedValue(Response.json({ records }))
  vi.stubGlobal('fetch', network)
  const snapshot = refs.map((ref) => ({ ...ref }))
  const pending = compareShelf('account', 'fixture', signal, snapshot)
  snapshot[0].slot = 2
  const result = await pending
  expect(result.map(({ slot }) => slot)).toEqual([6, 5, 4, 3, 2, 1])
  expect(result[0].space.settings.allowDomains).toEqual(['private.example'])
  expect(network).toHaveBeenCalledExactlyOnceWith('/api/spaces', {
    method: 'POST',
    cache: 'no-store',
    signal,
    headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'compare', refs }),
  })
})

it('validates selections and authentication before making a request', async () => {
  const network = vi.fn()
  vi.stubGlobal('fetch', network)
  const extra = { ...refs[0], name: 'private' }
  for (const selection of [[], [extra], [refs[0], refs[0]], [{ slot: 1, base: 0 }]])
    await expect(compareShelf('account', 'fixture', signal, selection)).rejects.toThrow('Choose')
  await expect(compareShelf('account', undefined, signal, refs)).rejects.toThrow('Sign in')
  await expect(compareShelf('account', 'fixture', AbortSignal.abort(), refs)).rejects.toThrow()
  expect(network).not.toHaveBeenCalled()
})

it('does not expose a partial, stale, incompatible or private account snapshot', async () => {
  const network = vi.fn()
  vi.stubGlobal('fetch', network)
  const first = records[0]
  const read = () => compareShelf('account', 'fixture', signal, refs)
  const withPolicy = (policy: unknown) => ({ ...first, document: { ...document, policy } })
  const privateCopy = {
    ...document.policy,
    settings: { ...document.policy.settings, mustWork: [] },
  }
  for (const items of [
    records.slice(1),
    [...records].reverse(),
    [records[1], ...records.slice(1)],
    [{ ...first, revision: 2 }, ...records.slice(1)],
    [{ ...first, document: null }, ...records.slice(1)],
    [withPolicy(privateCopy), ...records.slice(1)],
    [withPolicy({ ...document.policy, rulePackVersion: 'old' }), ...records.slice(1)],
  ]) {
    network.mockResolvedValueOnce(Response.json({ records: items }))
    await expect(read()).rejects.toThrow()
  }
  network.mockResolvedValueOnce(new Response('unavailable', { status: 409 }))
  await expect(read()).rejects.toThrow('Another tab')
  network.mockResolvedValueOnce(new Response('unavailable', { status: 401 }))
  await expect(read()).rejects.toThrow('Sign in')
  network.mockResolvedValueOnce(new Response('unavailable', { status: 429 }))
  await expect(read()).rejects.toThrow('Too many requests')
})
