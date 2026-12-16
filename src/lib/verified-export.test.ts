import { afterEach, expect, it, vi } from 'vitest'
import { buildExport, resolveRules, rulePack } from './blocklists'
import { fingerprint } from './file-digest'
import { defaultSettings } from './rules-storage'
import { ExportChanged, verifiedExport } from './verified-export'

const settings = {
  ...defaultSettings(),
  mustWork: ['private.example'],
  blockDomains: ['character.ai', 'civitai.com'],
  allowDomains: ['child.local.example', 'city.local.example'],
}
const { blocked, allowed } = resolveRules(settings)
const file = buildExport(settings.exportFormat, blocked, allowed)
const signal = new AbortController().signal
const download = () => verifiedExport('id&format=hosts', settings, 'key', signal)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('uses a reproducible order for exported domains even in a browser with different collation', () => {
  const collator = new Intl.Collator('cs')
  vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (
    this: string,
    value: string,
  ) {
    return collator.compare(this, value)
  })
  const result = resolveRules(settings)
  expect(result.blocked).toEqual([...blocked].sort())
  expect(result.allowed).toEqual([...allowed].sort())
})

it('pins the reviewed file without sending checks or settings', async () => {
  const tag = '"' + (await fingerprint(file)) + '"'
  const fetch = vi
    .fn()
    .mockResolvedValue(
      new Response(file, { headers: { ETag: tag, 'X-Rule-Pack-Version': rulePack.version } }),
    )
  vi.stubGlobal('fetch', fetch)
  expect(await download()).toBe(file)
  expect(fetch).toHaveBeenCalledWith('/api/export?policyId=id%26format%3Dhosts', {
    headers: { Authorization: 'Bearer key', 'If-Match': tag },
    cache: 'no-store',
    signal,
  })
})

it('fails closed on stale, missing or inconsistent validators and on modified bytes', async () => {
  const tag = '"' + (await fingerprint(file)) + '"'
  const headers = { ETag: tag, 'X-Rule-Pack-Version': rulePack.version }
  for (const response of [
    new Response(null, { status: 412 }),
    new Response(file),
    new Response(file, { headers: { ...headers, ETag: 'W/' + tag } }),
    new Response(file, { headers: { ...headers, 'X-Rule-Pack-Version': 'old' } }),
    new Response('!' + file.slice(1), { headers }),
    new Response('\uFEFF' + file, { headers }),
  ]) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
    await expect(download()).rejects.toBeInstanceOf(ExportChanged)
  }
})
it('reports an authorization failure separately', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })))
  await expect(download()).rejects.toThrow('Download failed')
})
