import { it, expect } from 'vitest'
import { defaultSettings } from './rules-storage'
import {
  readSites,
  siteCSV,
  analyzeSites,
  labReport,
  labReview,
  policiesForSites,
  samples,
} from './policy-lab'
import { presetDraft } from './guided-setup'
const base = defaultSettings()

it('ingests a mixed spreadsheet, normalizes IDNs, strips URL paths and preserves exact hosts', () => {
  const raw =
    '\uFEFF"site","goal"\r\n"HTTPS://WWW.CAFE.Example:443/a,b?token=x","allow"\r\nwww.cafe.example,check\nmañana.example\tblock\nwww.cafe.example,allow'
  const list = readSites(raw)
  expect(list.duplicates).toBe(2)
  expect(list.sites).toEqual([
    { host: 'www.cafe.example', goal: 'allow' },
    { host: 'xn--maana-pta.example', goal: 'block' },
  ])
  expect(readSites(siteCSV(list.sites)).sites).toEqual(list.sites)
  expect(siteCSV(list.sites)).not.toMatch(/token|https|443/i)
})
it.each([
  'a.example\t\tblock',
  '\ta.example\tblock',
  '',
  'site,goal',
  'localhost',
  '10.0.0.2',
  'https://user:secret@example.com',
  'a.example,block\na.example,allow',
  'a.example,allow,more',
  'a.example,oops',
  '"a.example,allow',
  'ftp://a.example',
  'a.example,=CMD()',
])('rejects ambiguous or malformed input %s', (input) => expect(() => readSites(input)).toThrow())
it('never truncates a long list and never serializes a spreadsheet formula', () => {
  const text = Array.from({ length: 500 }, (_, i) => 'site' + i + '.example').join('\n')
  expect(readSites(text).sites.length).toBe(500)
  expect(() => readSites(text + '\nlast.example')).toThrow(/500/)
  expect(() => readSites('é'.repeat(135000))).toThrow(/256 KB/)
  expect(() => siteCSV([{ host: '=HYPERLINK()', goal: 'check' }])).toThrow()
})
it('counts inherited blocks, aliases, unsupported results and goals separately', () => {
  const input = readSites(
    'api.openai.com,allow\nprivate-marker.example,block\nwww.chatgpt.com,block',
  ).sites
  const model = analyzeSites(presetDraft(base, 'focus'), input)
  expect(model.rows[0]?.traces[0]).toMatchObject({ blocked: true, rule: 'openai.com' })
  expect(model.rows[0]?.traces[1]?.blocked).toBe(false)
  expect(model.counts[0]).toMatchObject({ conflicts: 2, blocked: 2, allowed: 1 })
  expect(model.counts[2]).toMatchObject({ target: 'safari', conflicts: 2 })
  expect(model.counts[6]).toMatchObject({ unavailable: 3, blocked: 0, allowed: 0, conflicts: 0 })
  expect(model.different).toBe(1)
  for (const count of model.counts)
    expect(count.allowed + count.blocked + count.unavailable).toBe(3)
  expect(JSON.stringify(labReport(model))).not.toMatch(
    /private-marker|openai|chatgpt|www|hostname/i,
  )
})
it('keeps current tests and overrides and never saves check-only rows as rules', () => {
  const sites = readSites(samples.Developer).sites
  const settings = { ...base, mustBlock: ['chatgpt.com'], blockDomains: ['private.example'] }
  const preview = labReview(settings, sites, 'focus')
  expect(preview.settings.allowDomains).toContain('api.openai.com')
  expect(preview.settings.blockDomains).toEqual(['private.example'])
  expect(preview.settings.mustBlock).toEqual(['chatgpt.com', 'claude.ai'])
  expect(preview.settings.mustWork).not.toContain('docs.openai.com')
  expect(preview.plans.every((p) => p.ready)).toBe(true)
  expect(settings.allowDomains).toEqual([])
})
it('withholds unsafe alias changes, contradictory checks and overflowing transfers', () => {
  expect(() =>
    policiesForSites({ ...base, mustBlock: ['a.example'] }, readSites('a.example,allow').sites),
  ).toThrow(/opposing/)
  for (const sites of ['www.a.example,block', 'example.org,allow\nchild.example.org,block']) {
    const policy = { ...base, blockDomains: ['example.org'] }
    expect(() => labReview(policy, readSites(sites).sites, 'focus')).toThrow()
  }
  const more = {
    ...base,
    allowDomains: Array.from({ length: 501 }, (_, i) => 'a' + i + '.example'),
  }
  expect(
    policiesForSites(more, readSites('api.openai.com,check').sites).every((p) => !p.ready),
  ).toBe(true)
})
it('offers at least one valid plan for each complete example', () => {
  for (const sample of Object.values(samples))
    expect(policiesForSites(base, readSites(sample).sites).some((p) => p.ready)).toBe(true)
})

it('includes inherited changes on check-only sites without promoting them to goals', () => {
  const result = labReview(
    base,
    readSites('example.org,block\nchild.example.org,check').sites,
    'focus',
  )
  expect(result.rows.find((row) => row.host === 'child.example.org')).toMatchObject({
    browser: true,
  })
  expect(result.settings.mustBlock).toEqual(['example.org'])
})
