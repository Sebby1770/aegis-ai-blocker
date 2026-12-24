import { beforeEach, expect, it, vi } from 'vitest'
import handler from '../week-plan.js'
import { testHandler } from './test-handler.js'
import pack from '../../extension/rules/pack.json' with { type: 'json' }

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('./supabase.js', () => ({
  hasSupabaseAdmin: () => false,
  authenticateBearer: async (token: string) => (token === 'Bearer owner' ? { id: 'owner' } : null),
  supabaseAdmin: () => ({ rpc }),
}))
const request = testHandler(handler, 'week-plan')
const headers = { authorization: 'Bearer owner', 'content-type': 'application/json' }
const post = (input: unknown) => request({ headers, method: 'POST', body: JSON.stringify(input) })
const period = { days: [4, 1], start: '10:00', end: '14:00', policyId: 'focus' }
const plan = { kind: 'aegis-week', version: 1, rulePackVersion: pack.version, windows: [period] }
const save = { action: 'save', base: 0, plan }
const state = { plan, updatedAt: '2026-12-24T11:01:00+00:00', revision: 1 }
beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: state })
})

it('uses only the account identified by the token', async () => {
  expect((await request()).status).toBe(401)
  expect((await request({ headers }, '?id=other')).status).toBe(400)
  expect((await post({ ...save, owner: 'other' })).status).toBe(400)
  expect(rpc).not.toHaveBeenCalled()
  const read = await request({ headers })
  expect(read.headers.get('cache-control')).toBe('no-store')
  expect(read.status).toBe(200)
  expect(rpc).toHaveBeenCalledWith('manage_week_plan', {
    p_user_id: 'owner',
    p_command: { action: 'read' },
  })
})

it('saves only canonical windows and scopes deletion to the current revision', async () => {
  const result = await post(save)
  expect(await result.json()).toMatchObject({ plan: { windows: [{ days: [1, 4] }] } })
  expect(rpc.mock.lastCall?.[1].p_command.plan.windows[0].days).toEqual([1, 4])
  rpc.mockResolvedValue({ data: { ...state, revision: 2, plan: null } })
  const remove = { action: 'delete', base: 1 }
  expect(await (await post(remove)).json()).toMatchObject({ revision: 2, plan: null })
  expect(rpc.mock.lastCall?.[1]).toEqual({ p_user_id: 'owner', p_command: remove })
})
it('refuses private fields, overlaps and outdated presets before storage', async () => {
  for (const bad of [
    { ...plan, allowDomains: [] },
    { ...plan, windows: [{ ...period, host: 'example.com' }] },
    { ...plan, windows: [period, period] },
    { ...plan, rulePackVersion: 'old' },
    null,
  ])
    expect((await post({ ...save, plan: bad })).status).toBe(400)
  expect((await post({ ...save, base: -1 })).status).toBe(400)
  expect((await post({ ...save, plan: 'x'.repeat(8192) })).status).toBe(413)
  expect(rpc).not.toHaveBeenCalled()
})
it('keeps stale catalogs removable and reports write conflicts', async () => {
  rpc.mockResolvedValueOnce({ data: { ...state, plan: { ...plan, rulePackVersion: 'old' } } })
  expect(await (await request({ headers })).json()).toEqual({
    ...state,
    plan: null,
    incompatible: true,
  })
  rpc.mockResolvedValueOnce({ data: { error: 'revision_conflict' } })
  expect((await post(save)).status).toBe(409)
})
it('never forwards malformed stored contents', async () => {
  rpc.mockResolvedValueOnce({ data: { ...state, plan: { ...plan, extra: 'private site' } } })
  const res = await request({ headers })
  expect(res.status).toBe(503)
  expect(await res.text()).not.toContain('private site')
})
