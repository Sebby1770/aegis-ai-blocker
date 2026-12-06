import { describe, expect, it } from 'vitest'
import { diagnoseDomains } from './domain-diagnostics'
import { defaultSettings } from './rules-storage'
import { isDomainBlocked, resolveRules, rulePack } from './blocklists'
import { policies, settingsForPolicy } from './policies'

describe('batch domain diagnostics', () => {
  it.each(policies.map((policy) => [policy.name, policy] as const))('matches resolved exports for every catalog domain under %s', (_, policy) => {
    const settings = settingsForPolicy(policy, 'adguard')
    settings.allowDomains = ['openai.com', 'work.example.com']
    settings.blockDomains = ['example.com', 'api.openai.com']
    const resolved = resolveRules(settings)
    const domains = [...new Set(rulePack.categories.flatMap((category) => category.services.flatMap((service) => service.domains))), 'work.example.com', 'example.com', 'ai.example.com']
    // Check in bounded batches, including descendants that only match parent rules.
    const inputs = domains.flatMap((domain) => [domain, `test.${domain}`])
    for (let start = 0; start < inputs.length; start += 100) {
      const { results } = diagnoseDomains(inputs.slice(start, start + 100).join('\n'), settings)
      for (const result of results) {
        const expected = !isDomainBlocked(result.domain!, resolved.allowed).blocked && isDomainBlocked(result.domain!, resolved.blocked).blocked
        expect(result.explanation?.status === 'blocked', `${policy.name}: ${result.domain}`).toBe(expected)
      }
    }
  })
  it('uses categories, strict mode, and allow/block precedence from current settings', () => {
    const settings = defaultSettings()
    settings.enabledCategories.chat = false
    settings.allowDomains = ['claude.ai']
    settings.blockDomains = ['claude.ai', 'example.com']
    const { results } = diagnoseDomains('chatgpt.com\nhttps://claude.ai/chat,example.com;huggingface.co', settings)
    expect(results.map((result) => result.explanation?.status)).toEqual(['allowed', 'allowed', 'blocked', 'strict-only'])
  })
  it('marks invalid input separately from allowed domains', () => {
    const { results } = diagnoseDomains('not a host\nhttps://chatgpt.com/path\nlocalhost', defaultSettings())
    expect(results[0]?.explanation).toBeNull()
    expect(results[1]?.domain).toBe('chatgpt.com')
    expect(results[2]?.domain).toBeNull()
  })
  it('deduplicates identical entries and caps work at 100 domains', () => {
    const values = Array.from({ length: 102 }, (_, i) => `service${i}.example.com`)
    const { results, omitted } = diagnoseDomains([...values, values[0]].join('\n'), defaultSettings())
    expect(results).toHaveLength(100)
    expect(omitted).toBe(2)
    expect(diagnoseDomains(' , ;\n', defaultSettings()).results).toEqual([])
  })
})
