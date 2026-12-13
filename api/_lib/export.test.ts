import { randomUUID } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'
import { createPolicyBackup } from '../../src/lib/policy-backup.js'
import { defaultSettings } from '../../src/lib/rules-storage.js'
import handler from '../export.js'
import { testHandler } from './test-handler.js'

const { from, writeAuditLog, authenticateBearer } = vi.hoisted(() => ({
  from: vi.fn(),
  writeAuditLog: vi.fn(),
  authenticateBearer: vi.fn(),
}))
vi.mock('./supabase.js', () => ({
  hasSupabaseAdmin: () => false,
  authenticateBearer,
  supabaseAdmin: () => ({ from }),
  writeAuditLog,
}))

const request = testHandler(handler, 'export')
const owner = randomUUID()
const other = randomUUID()
const revoked = randomUUID()
const policyId = randomUUID()
const savedQuery = '?policyId=' + policyId
const download = (query = '', account = owner) =>
  request({ headers: { authorization: 'Bearer ' + account } }, query)

// Filtering real fixture rows catches accidentally omitted owner, policy ID,
// or license-status constraints even when Supabase itself is unavailable.
const backup = JSON.parse(
  createPolicyBackup({
    ...defaultSettings(),
    exportFormat: 'dnsmasq',
    allowDomains: ['chatgpt.com', 'work.example.com'],
    blockDomains: ['example.com', 'api.chatgpt.com'],
  }),
)
const tables: Record<string, Record<string, unknown>[]> = {
  lifetime_licenses: [
    { user_id: owner, status: 'active' },
    { user_id: other, status: 'active' },
    { user_id: revoked, status: 'revoked' },
  ],
  policy_history: [{ user_id: owner, id: policyId, backup }],
}

beforeEach(() => {
  vi.clearAllMocks()
  authenticateBearer.mockImplementation((value?: string) => (value ? { id: value.slice(7) } : null))
  from.mockImplementation((table: string) => {
    let rows = tables[table]
    return {
      select() {
        return this
      },
      eq(column: string, value: string) {
        rows = rows.filter((row) => row[column] === value)
        return this
      },
      limit() {
        return this
      },
      async maybeSingle() {
        return { data: rows[0] ?? null, error: null }
      },
    }
  })
})

it('rejects anonymous and revoked callers before reading a saved policy', async () => {
  expect((await request(undefined, savedQuery)).status).toBe(401)
  expect(from).not.toHaveBeenCalled()
  expect((await download(savedQuery, revoked)).status).toBe(403)
  expect(from.mock.calls).toEqual([['lifetime_licenses']])
  expect(writeAuditLog).not.toHaveBeenCalled()
})

it('returns the same error for an unknown ID and another licensed user’s policy', async () => {
  for (const result of [await download(savedQuery, other), await download('?policyId=' + randomUUID())]) {
    expect(result.status).toBe(404)
    expect(await result.json()).toEqual({ error: 'policy_not_found', requestId: expect.any(String) })
  }
  expect(writeAuditLog).not.toHaveBeenCalled()
})

it('uses the saved format, parent allow precedence and custom blocks without logging domains', async () => {
  const result = await download(savedQuery)
  expect(result.status).toBe(200)
  expect(result.headers.get('content-disposition')).toContain('aegis-ai-blocker-dnsmasq.txt')
  const text = await result.text()
  expect(text).toContain('address=/example.com/0.0.0.0')
  expect(text).toContain('server=/work.example.com/#')
  expect(text).toContain('server=/chatgpt.com/#')
  expect(text).not.toContain('address=/chatgpt.com/')
  expect(text).not.toContain('address=/api.chatgpt.com/')
  expect(writeAuditLog).toHaveBeenCalledWith(
    expect.objectContaining({
      userId: owner,
      metadata: { format: 'dnsmasq', savedPolicy: true, strict: false },
    }),
  )
  expect(JSON.stringify(writeAuditLog.mock.calls)).not.toContain('example.com')
})

it('allows a format override without changing the saved policy', async () => {
  const result = await download(savedQuery + '&format=safari')
  expect(result.headers.get('content-type')).toContain('application/json')
  const rules = await result.json()
  if (!Array.isArray(rules)) throw new Error('Expected a Safari rule array')
  expect(rules.at(-1).action.type).toBe('ignore-previous-rules')
  expect(backup.settings.exportFormat).toBe('dnsmasq')
})

it('rejects ambiguous overrides, duplicates and malformed IDs', async () => {
  for (const query of [
    savedQuery + '&strict=0',
    savedQuery + '&policyId=' + policyId,
    '?policyId=invalid',
    '?strict=0&strict=1',
    '?format=plain&format=hosts',
  ])
    expect((await download(query)).status).toBe(400)
  expect(from).not.toHaveBeenCalled()
})

it('preserves the original AdGuard default and explicit strict-mode export', async () => {
  const standard = await download()
  expect(standard.headers.get('content-disposition')).toContain('aegis-ai-blocker-adguard.txt')
  const body = await standard.text()
  expect(body).toContain('||chatgpt.com^')
  expect(body).not.toContain('||grammarly.com^')
  const strict = await download('?strict=1')
  expect(strict.headers.get('content-disposition')).toContain('aegis-ai-blocker-adguard-strict.txt')
  expect(await strict.text()).toContain('||grammarly.com^')
  expect(from).not.toHaveBeenCalledWith('policy_history')
})

it('rejects local requirements in account export queries', async () => {
  for (const key of ['mustWork', 'mustBlock']) {
    expect((await download('?' + key + '=private.example.com')).status).toBe(400)
  }
  expect(from).not.toHaveBeenCalled()
})
