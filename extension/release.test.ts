import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
// @ts-expect-error — shipped as browser-native JavaScript
import { sha256, verifyRelease } from './release.js'
// @ts-expect-error — shipped as browser-native JavaScript
import { canonicalRules, createController } from './controller.js'
import pack from './rules/pack.json'

const pins = vi.hoisted(() => ({} as Record<string, string>))
vi.mock('./config.js', () => ({ RELEASE_KEYS: pins, REMOTE_PACK_URL: 'https://fixtures.test/release.json' }))

const pair = generateKeyPairSync('ed25519')
const publicKey = Buffer.from(pair.publicKey.export({ format: 'jwk' }).x!, 'base64url').toString('base64')
const options = { keys: { active: publicKey }, client: '2.4.0', now: 1000 }
async function release(data: unknown = pack, overrides = {}) {
  const payload = JSON.stringify(data)
  const manifest = JSON.stringify({
    schema: 1, counter: 4, key: 'active', digest: await sha256(payload),
    expires: 5000, minimum: '2.3.0', ...overrides,
  })
  return { manifest, signature: sign(null, Buffer.from(manifest), pair.privateKey).toString('base64'), payload }
}

describe('offline release trust', () => {
  it('accepts only pinned signatures, supports overlapping keys and removes trust when a key is retired', async () => {
    const envelope = await release()
    expect((await verifyRelease(envelope, options)).pack.version).toBe(pack.version)
    expect(await verifyRelease(envelope, { ...options, keys: { retired: publicKey } })).toBeNull()
    expect(await verifyRelease(envelope, { ...options, keys: { ...options.keys, second: publicKey } })).toBeTruthy()
    expect(await verifyRelease({ ...envelope, signature: 'X'.repeat(88) }, options)).toBeNull()
    expect(await verifyRelease({ ...envelope, manifest: envelope.manifest + ' ' }, options)).toBeNull()
    expect(await verifyRelease({ ...envelope, payload: envelope.payload.slice(0, -1) }, options)).toBeNull()
    expect(await verifyRelease({ ...envelope, payload: envelope.payload.replace('openai', 'unknown') }, options)).toBeNull()
  })
  it('rejects expired, partial, oversized, malformed and incompatible signed candidates', async () => {
    for (const override of [{ minimum: '2.10.0' }, { expires: 1000 }, { schema: 2 }, { counter: 0 }]) {
      expect(await verifyRelease(await release(pack, override), options)).toBeNull()
    }
    const invalid = { ...pack, services: [...pack.services, { ...pack.services[0], domains: ['unrelated.test', '*'] }] }
    expect(await verifyRelease(await release(invalid), options)).toBeNull()
    const overflow = { ...pack, services: Array.from({ length: 501 }, () => pack.services[0]) }
    expect(await verifyRelease(await release(overflow), options)).toBeNull()
    const expired = await release(pack, { expires: 999 })
    expect(await verifyRelease(expired, { ...options, installed: true })).toBeTruthy()
  })

  it('rejects a replay, a reused sequence number or a changed body under the same pack version', async () => {
    const api = { storage: { local: {
      get: async (defaults: object) => ({ ...defaults, releaseCounter: 5, releaseDigest: 'prior' }),
      set: async () => {},
    } } }
    for (const [counter, version] of [[4, '2027.01.01'], [5, '2027.01.01'], [6, pack.version]]) {
      const body = { ...pack, version, services: pack.services.slice(1) }
      const candidate = await verifyRelease(await release(body, { counter }), options)
      expect(candidate).toBeTruthy()
      const controller = createController(api, { loadBundled: async () => pack, fetchPack: async () => candidate, now: () => options.now })
      expect((await controller.refresh()).ok).toBe(false)
    }
  })
})

it('ignores DNR ordering but detects changes to priorities and narrowing conditions', () => {
  const first = { id: 1, priority: 1, condition: { resourceTypes: ['script', 'image'] } }
  const second = { id: 2, priority: 2 }
  const original = canonicalRules([first, second])
  expect(canonicalRules([second, { condition: { resourceTypes: ['image', 'script'] }, id: 1, priority: 1 }])).toBe(original)
  expect(canonicalRules([second, { ...first, priority: 4 }])).not.toBe(original)
  expect(canonicalRules([second, { ...first, condition: { ...first.condition, domainType: 'firstParty' } }])).not.toBe(original)
})

it('promotes only a signed, conflict-free candidate and recovers via a higher signed counter', async () => {
  const storage: Record<string, unknown> = { mustWork: ['keep.example'] }
  let installed: unknown[] = []
  const api = {
    runtime: { getManifest: () => ({ version: options.client }) },
    storage: { session: { get: async () => ({}) }, local: {
      get: async (defaults: object) => ({ ...defaults, ...storage }),
      set: async (values: object) => { Object.assign(storage, values) },
    } },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    alarms: { clear: async () => true, create: async () => {} },
    declarativeNetRequest: {
      getSessionRules: async () => [],
      getDynamicRules: async () => installed,
      updateDynamicRules: async ({ addRules }: { addRules: unknown[] }) => { installed = addRules },
    },
  }
  const expires = Date.now() + 360000
  const candidate = async (version: string, counter: number, host?: string) => {
    const next = structuredClone(pack)
    next.version = version
    if (host) next.services[0].domains.push(host)
    return release(next, { counter, expires })
  }
  let pending = await candidate('2026.07.01', 1, 'new.example')
  pins.active = publicKey
  vi.stubGlobal('chrome', api)
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(pending)))
  try {
    const create = () => createController(api, { loadBundled: async () => pack })
    const original = await create().apply()
    const promoted = await create().refresh()
    expect(promoted.ok).toBe(true)
    expect(storage.releaseCounter).toBe(1)
    expect(promoted.receipt.digest).not.toBe(original.receipt.digest)
    expect((await create().start()).receipt.digest).toBe(promoted.receipt.digest)
    pending = await candidate('2026.07.02', 2, 'keep.example')
    expect((await create().refresh()).ok).toBe(false)
    expect(storage.releaseCounter).toBe(1)
    expect((await create().apply()).receipt.digest).toBe(promoted.receipt.digest)
    pending = await candidate('2026.07.03', 3)
    expect((await create().refresh()).receipt.digest).toBe(original.receipt.digest)
    expect(storage.releaseCounter).toBe(3)
    pending = await candidate('2026.07.04', 2, 'replay.example')
    expect((await create().refresh()).ok).toBe(false)
    expect((await create().start()).receipt.digest).toBe(original.receipt.digest)
  } finally {
    delete pins.active
    vi.unstubAllGlobals()
  }
})
