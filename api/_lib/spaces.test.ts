import { beforeEach, it, vi, expect } from 'vitest'
import handler from '../spaces.js'
import { testHandler } from './test-handler.js'
import pack from '../../extension/rules/pack.json' with { type: 'json' }
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('./supabase.js', () => ({
  hasSupabaseAdmin: () => false,
  authenticateBearer: async (token: string) =>
    token === 'Bearer fixture' ? { id: 'customer' } : null,
  supabaseAdmin: () => ({ rpc }),
}))
const request = testHandler(handler, 'spaces')
const headers = { authorization: 'Bearer fixture', 'content-type': 'application/json' }
const post = (payload: unknown) =>
  request({ headers, method: 'POST', body: JSON.stringify(payload) })
const preset = pack.policies.find((p) => p.id === 'focus')!
const updatedAt = '2026-12-27T02:01:00.000Z'
const settings = {
  activePolicyId: preset.id,
  strictMode: preset.strict,
  exportFormat: 'adguard',
  enabledCategories: Object.fromEntries(
    pack.services.map((s) => [s.category, preset.block.includes(s.category)]),
  ),
  blockDomains: [],
  allowDomains: ['private.test'],
}
const policy = {
  kind: 'aegis-policy',
  version: 1,
  rulePackVersion: pack.version,
  createdAt: updatedAt,
  settings,
}
const document = { kind: 'aegis-space', version: 1, name: 'Dev', policy, week: null }
const save = { action: 'save', slot: 1, base: 0, document }
const record = { slot: 1, revision: 1, updatedAt, document }
beforeEach(() => rpc.mockReset().mockResolvedValue({ data: record }))
it('lists slot names for the authenticated owner without credentials or contents in URLs', async () => {
  expect((await request()).status).toBe(401)
  expect((await request({ headers }, '?slot=3')).status).toBe(400)
  expect((await post({ ...save, owner: 'other' })).status).toBe(400)
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValue({
    data: { slots: [{ slot: 1, name: 'Dev', revision: 1, pack: pack.version, updatedAt }] },
  })
  const result = await request({ headers })
  expect(result.status).toBe(200)
  expect(result.headers.get('cache-control')).toBe('no-store')
  expect(await result.text()).not.toContain('private.test')
  expect(rpc).toHaveBeenCalledWith('manage_space', {
    p_user_id: 'customer',
    p_command: { action: 'list' },
  })
})
it('refuses personal site checks, unexpected fields, invalid slots and recordings larger than the file limit', async () => {
  for (const bad of [
    { mustWork: ['a.test'] },
    { mustBlock: [] },
    { extra: 'private' },
    { allowDomains: ['https://site.example/private'] },
  ]) {
    expect(
      (
        await post({
          ...save,
          document: { ...document, policy: { ...policy, settings: { ...settings, ...bad } } },
        })
      ).status,
    ).toBe(400)
  }
  for (const slot of [0, 7, '2', 3.5]) expect((await post({ ...save, slot })).status).toBe(400)
  expect(
    (await post({ ...save, document: { ...document, metadata: 'x'.repeat(263000) } })).status,
  ).toBe(413)
  expect(rpc).not.toHaveBeenCalled()
})
it('checks write and open revisions, stale copies and deletes', async () => {
  expect(await (await post(save)).json()).toEqual(record)
  expect(await (await post({ action: 'open', slot: 1, base: 1 })).json()).toEqual(record)
  rpc.mockResolvedValueOnce({ data: { error: 'revision_conflict' } })
  expect((await post(save)).status).toBe(409)
  rpc.mockResolvedValueOnce({ data: { ...record, revision: 2, document: null } })
  expect((await post({ action: 'delete', slot: 1, base: 1 })).status).toBe(200)
})
it.each([
  { ...record, slot: 2 },
  { ...record, revision: 3 },
  { ...record, document: { ...document, token: 'private' } },
  { ...record, document: null },
])('fails closed for an invalid receipt %#', async (data) => {
  rpc.mockResolvedValueOnce({ data })
  const res = await post(save)
  expect(res.status).toBe(503)
  expect(await res.text()).not.toContain('private')
})

const refs = [{ slot: 6, base: 3 }, { slot: 1, base: 1 }]
const compare = { action: 'compare', refs }
const other = { ...record, slot: 6, revision: 3, document: { ...document, name: 'After hours' } }
const compareRequest = (payload: unknown) =>
  request({
    headers: { ...headers, 'x-real-ip': '192.0.2.23' },
    method: 'POST',
    body: JSON.stringify(payload),
  })

it('reads exactly the selected revisions with one account-scoped RPC, in request order', async () => {
  const data = { records: [other, record] }
  rpc.mockResolvedValueOnce({ data })
  const result = await compareRequest(compare)
  expect(result.status).toBe(200)
  expect(result.headers.get('cache-control')).toBe('no-store')
  expect(await result.json()).toEqual(data)
  expect(rpc).toHaveBeenCalledExactlyOnceWith('compare_spaces', {
    p_user_id: 'customer',
    p_refs: refs,
  })
})

it('rejects invalid selections, site data and supplied user IDs before reading any slots', async () => {
  const unauthorized = await request({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(compare),
  })
  expect(unauthorized.status).toBe(401)
  for (const payload of [
    { ...compare, owner: 'other' },
    { ...compare, goals: ['private.test'] },
    { ...compare, document },
    { ...compare, refs: [] },
    { ...compare, refs: Array(7).fill(refs[0]) },
    { ...compare, refs: [refs[0], { slot: 6, base: 2 }] },
    { ...compare, refs: [{ ...refs[1], name: 'Work' }] },
    ...[0, 7, '1', 1.5].map((slot) => ({ ...compare, refs: [{ slot, base: 1 }] })),
    ...[0, -1, 1.1, '1', 2147483648].map((base) => ({ ...compare, refs: [{ slot: 1, base }] })),
  ])
    expect((await compareRequest(payload)).status).toBe(400)
  expect(rpc).not.toHaveBeenCalled()
})

it('returns 409 for an unavailable selection without sending any documents', async () => {
  rpc.mockResolvedValueOnce({ data: { error: 'revision_conflict' } })
  const result = await compareRequest(compare)
  expect(result.status).toBe(409)
  expect(await result.json()).toMatchObject({ error: 'revision_conflict' })
})

it('fails the entire comparison on incomplete or inconsistent server data', async () => {
  const checks = { ...settings, mustBlock: [] }
  for (const records of [
    [other],
    [other, record, record],
    [record, other],
    [other, other],
    [other, { ...record, revision: 2 }],
    [other, { ...record, document: null }],
    [other, { ...record, document: { ...document, policy: { ...policy, settings: checks } } }],
    [other, { ...record, document: { ...document, policy: { ...policy, rulePackVersion: 'old' } } }],
  ]) {
    rpc.mockResolvedValueOnce({ data: { records } })
    const result = await compareRequest(compare)
    expect(result.status).toBe(503)
    expect(await result.text()).not.toMatch(/private.test|After hours|enabledCategories/)
  }
})
