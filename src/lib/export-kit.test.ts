import { strFromU8, unzipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { buildExport, resolveRules, rulePack, type ExportFormat } from './blocklists'
import { buildKit, parseKit } from './export-kit'
import { fingerprint } from './file-digest'
import { defaultSettings } from './rules-storage'
import { ExportChanged, verifiedKit } from './verified-export'

const settings = {
  ...defaultSettings(),
  mustWork: ['private.example'],
  blockDomains: ['extra.example'],
  allowDomains: ['work.extra.example'],
}
const rules = resolveRules(settings)
const paths = {
  adguard: 'adguard.txt',
  hosts: 'hosts.txt',
  dnsmasq: 'dnsmasq.conf',
  plain: 'domains.txt',
  safari: 'safari.json',
} satisfies Record<ExportFormat, string>
const all = Object.keys(paths) as ExportFormat[]

afterEach(() => vi.unstubAllGlobals())

it('accepts only nonempty sets of known format identifiers and fixes their order', async () => {
  expect(parseKit('safari,adguard,plain')).toEqual(['adguard', 'plain', 'safari'])
  for (const bad of [
    '',
    ',plain',
    'hosts,',
    'plain,plain',
    'hosts, safari',
    'constructor',
    '../hosts',
    'adguard.txt',
    'manifest.json',
    'hosts,'.repeat(12) + 'plain',
  ]) {
    expect(parseKit(bad)).toBeNull()
  }
  await expect(buildKit(rules, [])).rejects.toThrow()
  await expect(buildKit(rules, ['hosts', 'hosts'])).rejects.toThrow()
})

it('reproduces the selected rule files byte for byte, without checks or extra ZIP members', async () => {
  const { manifest, bytes } = await buildKit(rules, all)
  const members = unzipSync(bytes)
  expect(Object.keys(members)).toEqual([
    ...Object.values(paths),
    'manifest.json',
    'SHA256SUMS.txt',
  ])
  const files = await Promise.all(
    all.map(async (format) => {
      const name = paths[format]
      const text = buildExport(format, rules.blocked, rules.allowed)
      const expected = new TextEncoder().encode(text)
      expect(members[name]).toEqual(expected)
      expect(text).not.toContain('private.example')
      return { name, format, bytes: expected.byteLength, sha256: await fingerprint(text) }
    }),
  )
  expect(manifest).toEqual({ schema: 1, packVersion: rulePack.version, files })
  expect(JSON.parse(strFromU8(members['manifest.json']))).toEqual(manifest)
  expect(strFromU8(members['SHA256SUMS.txt'])).toBe(
    files.map((file) => file.sha256 + '  ' + file.name + '\n').join(''),
  )
})

it('produces identical bytes across time and selection order and binds the exact policy', async () => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(new Date('2026-01-01'))
    const first = await buildKit(rules, ['safari', 'hosts'])
    vi.setSystemTime(new Date('2027-06-30'))
    const second = await buildKit(rules, ['hosts', 'safari'])
    expect(second.bytes).toEqual(first.bytes)
    expect(Object.keys(unzipSync(second.bytes))).toEqual([
      'hosts.txt',
      'safari.json',
      'manifest.json',
      'SHA256SUMS.txt',
    ])
    const changed = await buildKit({ ...rules, allowed: [] }, ['hosts', 'safari'])
    expect(await fingerprint(changed.bytes.buffer)).not.toBe(
      await fingerprint(first.bytes.buffer),
    )
  } finally {
    vi.useRealTimers()
  }
})

it('pins an account kit to the reviewed archive and sends no settings or private checks', async () => {
  const signal = new AbortController().signal
  const formats: ExportFormat[] = ['adguard', 'safari']
  const { bytes } = await buildKit(rules, formats)
  const tag = '"' + (await fingerprint(bytes.buffer)) + '"'
  const headers = {
    ETag: tag,
    'X-Rule-Pack-Version': rulePack.version,
    'Content-Type': 'application/zip',
  }
  const fetch = vi.fn().mockResolvedValue(new Response(bytes, { headers }))
  vi.stubGlobal('fetch', fetch)
  const download = () => verifiedKit('id&format=hosts', settings, 'key', signal, formats)
  expect(new Uint8Array(await download())).toEqual(bytes)
  expect(fetch).toHaveBeenCalledWith(
    '/api/export?policyId=id%26format%3Dhosts&kit=adguard%2Csafari',
    {
      headers: { Authorization: 'Bearer key', 'If-Match': tag },
      cache: 'no-store',
      signal,
    },
  )
  const modified = bytes.slice()
  modified[modified.length - 1] ^= 1
  for (const response of [
    new Response(null, { status: 412 }),
    new Response(bytes),
    new Response(bytes, { headers: { ...headers, ETag: 'W/' + tag } }),
    new Response(bytes, { headers: { ...headers, 'X-Rule-Pack-Version': 'old' } }),
    new Response(bytes.slice(1), { headers }),
    new Response(modified, { headers }),
  ]) {
    fetch.mockResolvedValueOnce(response)
    await expect(download()).rejects.toBeInstanceOf(ExportChanged)
  }
})
