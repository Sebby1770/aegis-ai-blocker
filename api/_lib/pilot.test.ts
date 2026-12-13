import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPolicyBackup } from '../../src/lib/policy-backup.js'
import { defaultSettings } from '../../src/lib/rules-storage.js'
import ownerHandler from '../pilot.js'
import deviceHandler from '../pilot-device.js'
import { testHandler } from './test-handler.js'

const rpc = vi.hoisted(() => vi.fn())
const owner = randomUUID()
const origin = 'chrome-extension://' + 'a'.repeat(32)
const headers = { authorization: 'Bearer owner', 'content-type': 'application/json' }
const account = testHandler(ownerHandler, 'pilot')
const profile = testHandler(deviceHandler, 'pilot-device')
const post = (command: unknown) => account({ method: 'POST', headers, body: JSON.stringify(command) })
const send = (body: unknown, from = origin) =>
  profile({
    method: 'POST',
    headers: { origin: from, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
vi.mock('./supabase.js', () => ({
  hasSupabaseAdmin: () => false,
  authenticateBearer: async (token: string) => (token === 'Bearer owner' ? { id: owner } : null),
  supabaseAdmin: () => ({ rpc }),
}))

function proof(message: object) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const payload = JSON.stringify({ at: Date.now(), ...message })
  const signature = sign('sha256', Buffer.from('Aegis pilot v1\n' + payload), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  })
  return {
    payload,
    signature: signature.toString('base64url'),
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
  }
}

beforeEach(() => {
  vi.stubEnv('AEGIS_PILOT_ENABLED', 'true')
  vi.stubEnv('AEGIS_EXTENSION_ORIGIN', origin)
  rpc.mockReset().mockResolvedValue({ data: { revision: 1 }, error: null })
})
afterEach(() => {
  vi.unstubAllEnvs()
})

it('defaults to disabled and rejects impersonation, spoofed owners and unknown commands', async () => {
  vi.stubEnv('AEGIS_PILOT_ENABLED', '')
  expect((await post({ action: 'status' })).status).toBe(404)
  expect((await send(proof({ action: 'begin' }))).status).toBe(404)
  vi.stubEnv('AEGIS_PILOT_ENABLED', 'true')
  expect((await account({ method: 'POST' })).status).toBe(401)
  for (const body of [
    { action: 'status', userId: owner },
    { action: 'read', revision: -1 },
    { action: 'assign', revision: 1, deviceIds: [] },
    { action: 'erase' },
    { action: 'upload', command: 'something' },
  ])
    expect((await post(body)).status).toBe(400)
  expect(rpc).not.toHaveBeenCalled()
})

it('binds publication to the authenticated account and keeps private checks out of storage', async () => {
  const operationId = randomUUID()
  const backup = JSON.parse(createPolicyBackup(defaultSettings()))
  const command = { action: 'publish', operationId, base: 0, backup }
  expect((await post(command)).status).toBe(200)
  expect(rpc).toHaveBeenCalledWith('pilot_owner', { p_user_id: owner, p_command: command })
  backup.settings.mustWork = ['secret.example']
  expect((await post(command)).status).toBe(400)
  expect(rpc).toHaveBeenCalledTimes(1)
})

it('hashes both sides of the pairing code and verifies the extension origin and signature', async () => {
  const signed = proof({ action: 'begin' })
  expect((await send(signed, 'https://site.example')).status).toBe(403)
  const preflight = await profile({ method: 'OPTIONS', headers: { origin } })
  expect(preflight.headers.get('access-control-allow-origin')).toBe(origin)
  const response = await send(signed)
  expect(response.status).toBe(200)
  const { code } = (await response.json()) as { code: string }
  expect(code).toMatch(/^[a-f0-9]{32}$/)
  const { codeHash } = rpc.mock.calls[0][1].p_command
  expect(codeHash).toHaveLength(64)
  expect((await post({ action: 'pair', code, label: 'Work browser' })).status).toBe(200)
  expect(rpc.mock.calls[1][1].p_command).toEqual({
    action: 'pair',
    label: 'Work browser',
    codeHash,
    approval: expect.stringMatching(/^[a-f0-9]{8}$/),
  })
  expect(JSON.stringify(rpc.mock.calls)).not.toContain(code)
})

it('rejects forged, expired or unbounded device receipts and obscures revoked profile details', async () => {
  const receipt = {
    action: 'ack',
    revision: 1,
    digest: 'f'.repeat(64),
    adapter: '2.4.0',
    result: 'applied',
    checkedAt: Date.now(),
  }
  const signed = proof(receipt)
  for (const invalid of [
    { ...signed, payload: signed.payload.replace('applied', 'failed') },
    proof({ ...receipt, at: Date.now() - 150000 }),
    proof({ ...receipt, checkedAt: Date.now() - 150000 }),
    proof({ ...receipt, digest: null }),
    proof({ ...receipt, hostname: 'private.example.com' }),
    proof({ ...receipt, adapter: 'private.example.com' }),
  ])
    expect((await send(invalid)).status).toBe(401)
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({ data: { error: 'stale' } })
  expect((await send(signed)).status).toBe(409)
  expect(rpc.mock.calls[0][1].p_command).toMatchObject(receipt)
})
