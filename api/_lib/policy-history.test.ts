import { randomUUID } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'
import { createPolicyBackup, MAX_BACKUP_BYTES } from '../../src/lib/policy-backup.js'
import { defaultSettings } from '../../src/lib/rules-storage.js'
import handler from '../policy-history.js'
import { getPolicyBackup } from './policy-history.js'
import { testHandler } from './test-handler.js'

const { rpc, lookup, userId } = vi.hoisted(() => ({
  rpc: vi.fn(),
  lookup: { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn() },
  userId: '661776fb-c16a-4d52-9fcb-01aaaffaaea3',
}))

vi.mock('./supabase.js', () => ({
  hasSupabaseAdmin: () => false,
  authenticateBearer: async (token: string) => (token === 'Bearer test' ? { id: userId } : null),
  supabaseAdmin: () => ({ rpc, from: () => lookup }),
}))

const request = testHandler(handler, 'policy-history')
beforeEach(() => {
  vi.clearAllMocks()
  rpc.mockResolvedValue({ data: [], error: null })
})

const headers = { authorization: 'Bearer test', 'content-type': 'application/json' }
const post = (body: unknown) => request({ method: 'POST', headers, body: JSON.stringify(body) })
const backup = JSON.parse(createPolicyBackup(defaultSettings()))
const save = { action: 'save', name: ' Focus ', requestId: randomUUID(), backup }

it('requires an authenticated account and advertises the supported methods', async () => {
  expect((await request()).status).toBe(401)
  const response = await request({ method: 'OPTIONS', headers: { origin: 'http://localhost:5173' } })
  expect(response.headers.get('access-control-allow-methods')).toBe('GET, POST, OPTIONS')
  const rejected = await request({ method: 'DELETE', headers })
  expect(rejected.status).toBe(405)
  expect(rejected.headers.get('allow')).toBe('GET, POST, OPTIONS')
  expect(rpc).not.toHaveBeenCalled()
})

it('scopes reads and deletes to the verified user and prevents caching', async () => {
  const response = await request({ headers })
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await response.json()).toEqual({ entries: [] })
  expect(rpc).toHaveBeenCalledWith('manage_policy_history', { p_user_id: userId, p_action: 'list' })
  const id = randomUUID()
  expect((await post({ action: 'delete', id })).status).toBe(200)
  expect(rpc).toHaveBeenLastCalledWith('manage_policy_history', {
    p_user_id: userId,
    p_action: 'delete',
    p_id: id,
  })
})

it('writes only canonical settings under a stable save ID', async () => {
  const body = {
    ...save,
    backup: { ...backup, access_token: 'private', settings: { ...backup.settings, email: 'private' } },
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    expect((await post(body)).status).toBe(200)
    const args = rpc.mock.lastCall?.[1]
    expect(args).toMatchObject({ p_user_id: userId, p_action: 'save', p_name: 'Focus', p_id: save.requestId })
    expect(args.p_backup.settings.enabledCategories).toEqual(backup.settings.enabledCategories)
    expect(JSON.stringify(args)).not.toContain('private')
  }
})

it('rejects malformed, oversized, and account-spoofing mutations before reaching storage', async () => {
  for (const body of [
    { ...save, userId: randomUUID() },
    { ...save, name: '  ' },
    { ...save, name: 'x'.repeat(81) },
    { ...save, name: 'bad\nname' },
    { ...save, requestId: 'invalid' },
    { ...save, backup: { ...backup, version: 9 } },
    { ...save, backup: { ...backup, settings: { ...backup.settings, allowDomains: ['bad domain'] } } },
    { action: 'delete', id: 'invalid' },
  ])
    expect((await post(body)).status).toBe(400)
  expect((await post({ ...save, backup: { padding: 'x'.repeat(MAX_BACKUP_BYTES) } })).status).toBe(413)
  expect((await post({ ...save, name: 'x'.repeat(MAX_BACKUP_BYTES + 1024) })).status).toBe(413)
  expect(rpc).not.toHaveBeenCalled()
})

it('reports a temporary failure without exposing database details or exception lists', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'private.example' } })
    const response = await post({ ...save, name: 'private.example' })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({
      error: 'policy_history_unavailable',
      requestId: expect.any(String),
    })
    expect(JSON.stringify(log.mock.calls)).not.toContain('private.example')
  } finally {
    log.mockRestore()
  }
})

it('scopes single-backup exports by account and treats deleted receipts as missing', async () => {
  const id = randomUUID()
  lookup.maybeSingle.mockResolvedValueOnce({ data: { backup }, error: null })
  expect((await getPolicyBackup(userId, id))?.settings.strictMode).toBe(false)
  expect(lookup.eq).toHaveBeenCalledWith('user_id', userId)
  expect(lookup.eq).toHaveBeenCalledWith('id', id)
  lookup.maybeSingle.mockResolvedValueOnce({ data: { backup: null }, error: null })
  expect(await getPolicyBackup(userId, id)).toBeNull()
})

it('pages stable metadata without backup payloads, including equal timestamps', async () => {
  const createdAt = '2026-01-01T00:00:00.100843+00:00'
  const rows = Array.from({ length: 10 }, () => ({
    id: randomUUID(),
    createdAt,
    name: '🛡'.repeat(40),
    backup: { private: 'a'.repeat(250_000) },
  }))
  rpc.mockResolvedValueOnce({ data: rows, error: null })
  const raw = await (await request({ headers }, '?v=2')).text()
  expect(Buffer.byteLength(raw)).toBeLessThan(10 * 1024)
  expect(raw).not.toContain('private')
  expect(JSON.parse(raw).entries).toHaveLength(10)
  rpc.mockResolvedValueOnce({ data: rows.slice(0, 3), error: null })
  const page = (await (await request({ headers }, '?v=2&limit=2')).json()) as {
    entries: unknown[]
    nextCursor: string
  }
  expect(page.entries).toHaveLength(2)
  await request({ headers }, '?v=2&limit=2&cursor=' + page.nextCursor)
  expect(rpc).toHaveBeenLastCalledWith('policy_history_page', {
    p_action: 'list',
    p_user_id: userId,
    p_limit: 2,
    p_before_id: rows[1].id,
    p_before: createdAt,
  })
})

it('keeps assertions local and rejects ambiguous pagination', async () => {
  for (const query of [
    '?v=2&limit=11',
    '?v=2&cursor=invalid',
    '?v=2&id=bad',
    '?v=2&v=2',
    '?v=2&userId=' + userId,
  ]) {
    expect((await request({ headers }, query)).status).toBe(400)
  }
  for (const key of ['mustWork', 'mustBlock']) {
    const local = { ...backup, settings: { ...backup.settings, [key]: ['private.example.com'] } }
    expect((await post({ ...save, backup: local })).status).toBe(400)
  }
  expect(rpc).not.toHaveBeenCalled()
})

it('loads only the signed-in owner’s selected body and hides tombstones and foreign copies', async () => {
  const id = randomUUID()
  const query = '?v=2&id=' + id
  const entry = { id, name: 'Focus', createdAt: backup.createdAt, backup }
  lookup.maybeSingle.mockResolvedValueOnce({ data: entry, error: null })
  expect(await (await request({ headers }, query)).json()).toEqual({ entry })
  expect(lookup.eq.mock.calls).toEqual([
    ['user_id', userId],
    ['id', id],
  ])
  for (const data of [null, { backup: null }]) {
    lookup.maybeSingle.mockResolvedValueOnce({ data, error: null })
    const response = await request({ headers }, query)
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ error: 'policy_not_found' })
  }
})

it('returns only metadata after a v2 write', async () => {
  const response = await request({ method: 'POST', headers, body: JSON.stringify(save) }, '?v=2')
  expect(await response.json()).toEqual({ entries: [], nextCursor: null })
  expect(rpc).toHaveBeenCalledWith(
    'policy_history_page',
    expect.objectContaining({
      p_action: 'save',
      p_user_id: userId,
      p_limit: 10,
      p_id: save.requestId,
    }),
  )
})
