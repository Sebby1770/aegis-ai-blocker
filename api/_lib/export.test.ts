import { unzipSync, strFromU8 } from 'fflate'
import { createHash, randomUUID } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'
import { createPolicyBackup } from '../../src/lib/policy-backup.js'
import { rulePack } from '../../src/lib/blocklists.js'
import { defaultSettings } from '../../src/lib/rules-storage.js'
import handler from '../export.js'
import { testHandler } from './test-handler.js'

const { from, rpc, writeAuditLog, authenticateBearer } = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  writeAuditLog: vi.fn(),
  authenticateBearer: vi.fn(),
}))
vi.mock('./supabase.js', () => ({
  hasSupabaseAdmin: () => true,
  authenticateBearer,
  supabaseAdmin: () => ({ from, rpc }),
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
  rpc.mockResolvedValue({ data: true, error: null })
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
  for (const result of [
    await download(savedQuery, other),
    await download('?policyId=' + randomUUID()),
  ]) {
    expect(result.status).toBe(404)
    expect(await result.json()).toEqual({
      error: 'policy_not_found',
      requestId: expect.any(String),
    })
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
    '?metadata=0',
    '?metadata=1&metadata=1',
    '?metadata=true',
    '?metadata=1&unknown=1',
    '?metadata=1&format=bad',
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

const conditional = (tag: string, query = '', account = owner) =>
  request({ headers: { authorization: 'Bearer ' + account, 'if-none-match': tag } }, query)

async function checkBytes(response: Response) {
  expect(response.status).toBe(200)
  const raw = Buffer.from(await response.arrayBuffer())
  const digest = createHash('sha256').update(raw).digest()
  const sha256 = digest.toString('hex')
  expect(response.headers.get('etag')).toBe('"' + sha256 + '"')
  expect(response.headers.get('content-digest')).toBe('sha-256=:' + digest.toString('base64') + ':')
  expect(response.headers.get('content-length')).toBe(String(raw.length))
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(response.headers.get('cache-control')).toContain('private')
  expect(response.headers.get('x-rule-pack-version')).toBe(rulePack.version)
  return { raw, sha256, bytes: raw.length }
}

it.each(['adguard', 'hosts', 'dnsmasq', 'plain', 'safari'])(
  'describes the actual %s file without including names or identifiers',
  async (format) => {
    const query = savedQuery + '&format=' + format
    const file = await checkBytes(await download(query))
    const response = await download(query + '&metadata=1')
    expect(response.headers.has('content-disposition')).toBe(false)
    expect(response.headers.get('content-type')).toContain('application/json')
    const summary = await checkBytes(response)
    expect(summary.sha256).not.toBe(file.sha256)
    const lines = file.raw.toString('utf8').split('\n')
    const entries =
      format === 'safari'
        ? JSON.parse(file.raw.toString('utf8')).length
        : lines.filter((line) => line && !line.startsWith('#')).length
    const allow = format === 'hosts' || format === 'plain' ? 0 : 2
    expect(JSON.parse(summary.raw.toString('utf8'))).toEqual({
      schema: 1,
      format,
      packVersion: rulePack.version,
      bytes: file.bytes,
      sha256: file.sha256,
      rules: { block: entries - allow, allow },
    })
    expect(writeAuditLog.mock.lastCall?.[0].action).toBe('export.metadata')
    expect(JSON.stringify(writeAuditLog.mock.calls)).not.toContain('example.com')
  },
)

it('validates the default file, metadata and changes independently', async () => {
  const first = await checkBytes(await download())
  const tag = '"' + first.sha256 + '"'
  const summary = await checkBytes(await conditional(tag, '?metadata=1'))
  expect(JSON.parse(summary.raw.toString('utf8')).sha256).toBe(first.sha256)
  const strict = await checkBytes(await conditional(tag, '?strict=1'))
  expect(strict.sha256).not.toBe(first.sha256)
  expect((await conditional('"' + summary.sha256 + '"', '?metadata=1')).status).toBe(304)
  expect((await conditional(tag + ', broken')).status).toBe(200)
})

it('accepts quoted tags, weak validators, lists and wildcard only for a readable export', async () => {
  const first = await checkBytes(await download(savedQuery))
  const tag = '"' + first.sha256 + '"'
  for (const value of [tag, 'W/' + tag, '"other,tag", W/' + tag, '*']) {
    const result = await conditional(value, savedQuery)
    expect(result.status).toBe(304)
    expect(result.headers.get('etag')).toBe(tag)
    expect(result.headers.get('cache-control')).toContain('no-store')
    expect(result.headers.has('content-digest')).toBe(false)
    expect(result.headers.has('content-disposition')).toBe(false)
    expect(await result.text()).toBe('')
    expect(writeAuditLog.mock.lastCall?.[0].action).toBe('export.unchanged')
  }
})

it('rechecks authentication, license, policy ownership and guards before returning a validator', async () => {
  const query = savedQuery + '&metadata=1'
  const first = await checkBytes(await download(query))
  const tag = '"' + first.sha256 + '"'
  writeAuditLog.mockClear()
  const denied = async (response: Response, code: number) => {
    expect(response.status).toBe(code)
    expect(response.headers.has('etag')).toBe(false)
    expect(response.headers.has('content-digest')).toBe(false)
    expect(response.headers.get('cache-control')).toContain('no-store')
  }
  await denied(await request({ headers: { 'if-none-match': tag } }, query), 401)
  await denied(await conditional(tag, query, other), 404)
  await denied(await conditional('*', query + '&strict=1'), 400)
  await denied(await request({ method: 'POST', headers: { 'if-none-match': '*' } }, query), 405)
  rpc.mockResolvedValueOnce({ data: false, error: null })
  await denied(await conditional(tag, query), 429)
  const license = tables.lifetime_licenses[0]
  license.status = 'revoked'
  try {
    await denied(await conditional(tag, query), 403)
    await denied(await conditional('*', savedQuery), 403)
  } finally {
    license.status = 'active'
  }
  expect(writeAuditLog).not.toHaveBeenCalled()
})

it('refuses a stored local-only requirement even with a wildcard validator', async () => {
  const id = randomUUID()
  const invalidBackup = JSON.parse(
    createPolicyBackup({ ...defaultSettings(), mustWork: ['private.example'] }),
  )
  tables.policy_history.push({ user_id: owner, id, backup: invalidBackup })
  try {
    const result = await conditional('*', '?metadata=1&policyId=' + id)
    expect(result.status).toBe(409)
    expect(result.headers.has('etag')).toBe(false)
    expect(await result.text()).not.toContain('private.example')
  } finally {
    tables.policy_history.pop()
  }
})

const pinned = (tag: string, query = savedQuery, account = owner, otherTag?: string) =>
  request(
    {
      headers: {
        authorization: 'Bearer ' + account,
        'if-match': tag,
        ...(otherTag && { 'if-none-match': otherTag }),
      },
    },
    query,
  )
it('only sends the exact reviewed export when If-Match is supplied', async () => {
  const file = await checkBytes(await download(savedQuery))
  const tag = '"' + file.sha256 + '"'
  for (const valid of [tag, '*', '"a,b", ' + tag]) {
    expect((await checkBytes(await pinned(valid))).sha256).toBe(file.sha256)
  }
  for (const invalid of ['W/' + tag, tag + ', invalid', tag + ',', '"different"', file.sha256]) {
    const response = await pinned(invalid)
    expect(response.status).toBe(412)
    expect(response.headers.has('etag')).toBe(false)
    expect(response.headers.has('content-disposition')).toBe(false)
    expect(await response.json()).toMatchObject({ error: 'export_changed' })
  }
  expect((await pinned(tag, savedQuery + '&format=plain')).status).toBe(412)
  expect((await pinned(tag, savedQuery + '&metadata=1')).status).toBe(412)
  expect((await pinned(tag, savedQuery, owner, tag)).status).toBe(304)
  expect((await pinned('"different"', savedQuery, owner, '*')).status).toBe(412)
})
it('guards unreadable copies before testing preconditions', async () => {
  expect((await request({ headers: { 'if-match': '"test"' } }, savedQuery)).status).toBe(401)
  expect((await pinned('"test"', savedQuery, revoked)).status).toBe(403)
  expect((await pinned('"test"', savedQuery, other)).status).toBe(404)
  expect(writeAuditLog).not.toHaveBeenCalled()
})

it('serves reproducible verified export kits with only the selected files and checksums', async () => {
  const query = savedQuery + '&kit=safari,adguard'
  const res = await download(query)
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toBe('application/zip')
  const bytes = Buffer.from(await res.arrayBuffer())
  expect(res.headers.get('etag')).toBe('"' + createHash('sha256').update(bytes).digest('hex') + '"')
  const files = unzipSync(bytes)
  expect(Object.keys(files)).toEqual([
    'adguard.txt',
    'safari.json',
    'manifest.json',
    'SHA256SUMS.txt',
  ])
  const manifest = JSON.parse(strFromU8(files['manifest.json']!))
  expect(manifest.packVersion).toBe(rulePack.version)
  expect(manifest.files).toHaveLength(2)
  for (const file of manifest.files) {
    const data = files[file.name]!
    expect(file.bytes).toBe(data.length)
    expect(file.sha256).toBe(createHash('sha256').update(data).digest('hex'))
    expect(strFromU8(files['SHA256SUMS.txt']!)).toContain(file.sha256 + '  ' + file.name)
    expect(strFromU8(data)).toBe(
      await (await download(savedQuery + '&format=' + file.format)).text(),
    )
  }
  expect(JSON.stringify(manifest)).not.toMatch(/example.com|chatgpt/)
  expect(await (await download(savedQuery + '&kit=adguard,safari')).arrayBuffer()).toEqual(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
  )
  expect(
    (
      await request(
        { headers: { authorization: 'Bearer ' + owner, 'if-match': '"changed"' } },
        query,
      )
    ).status,
  ).toBe(412)
  expect(
    (
      await request(
        {
          headers: { authorization: 'Bearer ' + owner, 'if-none-match': res.headers.get('etag')! },
        },
        query,
      )
    ).status,
  ).toBe(304)
  expect((await download(query, other)).status).toBe(404)
  expect((await download(query, revoked)).status).toBe(403)
  expect(JSON.stringify(writeAuditLog.mock.calls)).not.toContain('example.com')
})
it('rejects ambiguous kit selections and unknown filenames', async () => {
  for (const value of [
    '',
    'plain,plain',
    'hosts&format=hosts',
    'safari&metadata=1',
    'adguard&kit=dnsmasq',
    '../plain',
    'constructor',
    'hosts,',
    'bad,safari',
  ]) {
    expect((await download(savedQuery + '&kit=' + value)).status).toBe(400)
  }
})

it('delivers the complete kit manifest without sending hostnames, policy identifiers or rule files', async () => {
  const query = savedQuery + '&inventory=1'
  const response = await download(query)
  expect(response.headers.has('content-disposition')).toBe(false)
  expect(response.headers.get('content-type')).toContain('application/json')
  const inventory = await checkBytes(response)
  expect(writeAuditLog.mock.lastCall?.[0].action).toBe('export.inventory')
  const body = inventory.raw.toString('utf8')
  expect(JSON.parse(body).files.length).toBe(5)
  expect(body).not.toContain(policyId)
  expect(body).not.toMatch(/work\.example|chatgpt|allowDomains|blockDomains/)
  const kit = await checkBytes(
    await download(savedQuery + '&kit=dnsmasq,hosts,adguard,plain,safari'),
  )
  expect(strFromU8(unzipSync(kit.raw)['manifest.json'])).toBe(body)
  const tag = '"' + inventory.sha256 + '"'
  expect((await pinned(tag, query)).status).toBe(200)
  expect((await pinned('"wrong"', query)).status).toBe(412)
  expect((await conditional(tag, query)).status).toBe(304)
  expect((await conditional(tag, query, other)).status).toBe(404)
  expect((await conditional(tag, query, revoked)).status).toBe(403)
  for (const extra of ['&metadata=1', '&format=hosts', '&inventory=1', '&kit=plain']) {
    expect((await download(query + extra)).status).toBe(400)
  }
})
