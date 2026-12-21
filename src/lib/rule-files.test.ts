import { expect, it, vi } from 'vitest'
import { buildInventory, buildKit, inventoryBytes, kitFormats } from './export-kit'
import { buildExport, resolveRules } from './blocklists'
import { defaultSettings } from './rules-storage'
import { fileSummary, matchFiles } from './rule-files'
import { unzipSync } from 'fflate'

const rules = resolveRules({ ...defaultSettings(), blockDomains: ['private-lab.example'] })
const file = (text: string) => new Blob([text])
const hosts = buildExport('hosts', rules.blocked, rules.allowed)
const signal = new AbortController().signal
it('verifies an inventory, renamed files, duplicates and the exact archive without parsing user archives', async () => {
  const inventory = await buildInventory(rules)
  const { bytes } = await buildKit(rules, kitFormats)
  expect(unzipSync(bytes)['manifest.json']).toEqual(inventoryBytes(inventory))
  const big = { size: 1e10, arrayBuffer: vi.fn() }
  const failures = { size: file(hosts).size, arrayBuffer: vi.fn().mockRejectedValue(Error()) }
  const results = await matchFiles(
    [file(hosts), file(hosts), file('!' + hosts.slice(1)), new Blob([bytes]), big, failures],
    rules,
    inventory,
    kitFormats,
    signal,
  )
  expect(big.arrayBuffer).not.toHaveBeenCalled()
  expect(results.map((r) => r.state)).toEqual([
    'match',
    'duplicate',
    'differs',
    'match',
    'differs',
    'unreadable',
  ])
  const report = fileSummary(results, inventory, kitFormats)
  expect(report.matched).toEqual(['hosts', 'zip'])
  expect(JSON.stringify(report)).not.toMatch(/private-lab|\.txt|sha256|[a-f0-9]{64}/)
  const different = await matchFiles([new Blob([bytes])], rules, inventory, ['plain'], signal)
  expect(different[0]?.state).toBe('differs')
})
it('checks limits and cancellation before file reads', async () => {
  const inventory = await buildInventory(rules)
  const input = { size: file(hosts).size, arrayBuffer: vi.fn() }
  await expect(
    matchFiles(Array(13).fill(input), rules, inventory, kitFormats, signal),
  ).rejects.toThrow(/12/)
  await expect(matchFiles([input], rules, inventory, [], AbortSignal.abort())).rejects.toThrow()
  expect(input.arrayBuffer).not.toHaveBeenCalled()
})
