import { describe, expect, it } from 'vitest'
import catalog from '../src/data/ai-services.json'
// @ts-expect-error — Node release command ships as plain JavaScript
import { reviewCatalog } from './catalog-review.mjs'

const today = '2026-12-06'
const review = (input = structuredClone(catalog)) => reviewCatalog(input, today)

describe('catalog release gate', () => {
  it('reports overdue legacy evidence separately from new behavior', () => {
    const report = review()
    expect(report).toMatchObject({ added: [], removed: [], changed: [], inherited: [], errors: [], newRisks: [] })
    expect(report.overdue).toHaveLength(73)
    expect(report.overdue).toContainEqual(expect.objectContaining({ name: 'OpenAI ChatGPT', interval: 14, due: '2026-06-25' }))
    expect(report.overdue).toContainEqual(expect.objectContaining({ name: 'Google Gemini', interval: 90, due: '2026-09-09' }))
  })
  it.each(['chatgpt.com', 'EXAMPLE.com', 'https://example.com', '127.0.0.1', 'www..example.com', '*.example.com'])('rejects malformed or duplicate %s', host => {
    const input = structuredClone(catalog)
    input.categories[0].services[0].domains.push(host)
    expect(review(input).errors.length).toBeGreaterThan(0)
  })
  it('requires explicit, fresh evidence when a new parent captures an existing host', () => {
    const input = structuredClone(catalog)
    const service = input.categories[0].services[0]
    service.domains.push('google.com')
    const report = review(input)
    expect(report.added).toContain('google.com')
    expect(report.inherited).toContainEqual({ policy: 'focus', host: 'gemini.google.com', parent: 'google.com' })
    expect(report.changed.length).toBeGreaterThan(0)
    expect(report.errors.length).toBeGreaterThan(0)
    Object.assign(service, { verified: today, owner: 'Catalog reviewer', note: 'Test fixture only', source: 'https://source.example' })
    expect(review(input).errors).toEqual([])
    service.verified = '2026-11-22'
    expect(review(input).errors.length).toBeGreaterThan(0)
  })
  it('detects deletions, risk classification changes and broadening of strict-only entries', () => {
    const input = structuredClone(catalog)
    input.categories[0].services[0].domains.shift()
    input.categories[0].services[1].breakageRisk = 'high'
    const strict = input.categories[0].services.find(entry => entry.strictOnly)!
    strict.strictOnly = false
    const report = review(input)
    expect(report.removed).toContain('chatgpt.com')
    expect(report.newRisks).toContainEqual(expect.objectContaining({ name: strict.name, reviewed: false }))
    expect(report.errors).toHaveLength(2)
  })
})
