import { describe, expect, it } from 'vitest'
import { explainDomain } from './explain'
import { getActiveDomains, isDomainBlocked, rulePack } from './blocklists'

describe('explainDomain', () => {
  it('explains an exact match with service and category', () => {
    const result = explainDomain('chatgpt.com', false)
    expect(result.status).toBe('blocked')
    expect(result.matchType).toBe('exact')
    expect(result.owner?.service).toBe('OpenAI ChatGPT')
    expect(result.owner?.categoryName).toBe('AI Chat')
    expect(result.reason).toContain('OpenAI ChatGPT')
  })

  it('explains a non-listed subdomain as a parent-domain match', () => {
    const result = explainDomain('help.openai.com', false)
    expect(result.status).toBe('blocked')
    expect(result.matchType).toBe('parent')
    expect(result.reason).toContain('parent domain openai.com')
  })

  it('marks strict-only services as allowed when strict mode is off', () => {
    const off = explainDomain('huggingface.co', false)
    expect(off.status).toBe('strict-only')
    expect(off.reason).toContain('only in strict mode')

    const on = explainDomain('huggingface.co', true)
    expect(on.status).toBe('blocked')
  })

  it('reports unknown domains as allowed', () => {
    const result = explainDomain('example.com', true)
    expect(result.status).toBe('allowed')
    expect(result.owner).toBeNull()
    expect(result.matchType).toBeNull()
  })

  it('does not match lookalike domains', () => {
    expect(explainDomain('notopenai.com', true).status).toBe('allowed')
    expect(explainDomain('openai.com.evil.net', true).status).toBe('allowed')
  })

  it('surfaces breakage risk and notes for risky services', () => {
    const result = explainDomain('bing.com', false)
    expect(result.owner?.breakageRisk).toBe('high')
    expect(result.owner?.note).toContain('Bing')
  })

  it('handles empty input gracefully', () => {
    const result = explainDomain('   ', false)
    expect(result.status).toBe('allowed')
    expect(result.normalized).toBe('')
  })
})

it('honors a disabled category while retaining exception precedence', () => {
  expect(explainDomain('chatgpt.com', false, {}, { chat: false }).status).toBe('allowed')
  expect(explainDomain('chatgpt.com', false, {}, { chat: false }).reason).toContain('switched off')
  expect(explainDomain('chatgpt.com', false, { block: ['chatgpt.com'] }, { chat: false }).status).toBe('blocked')
  expect(explainDomain('chatgpt.com', false, { allow: ['chatgpt.com'], block: ['chatgpt.com'] }, { chat: true }).status).toBe('allowed')
})

it('still blocks an API subdomain through an enabled parent category', () => {
  const result = explainDomain('api.openai.com', false, {}, { chat: true, api: false })
  expect(result.status).toBe('blocked')
  expect(result.owner?.categoryId).toBe('chat')
  expect(result.matchType).toBe('parent')
})

it('matches effective pack coverage across every category combination and strict mode', () => {
  const categories = rulePack.categories
  const domains = categories.flatMap((category) => category.services.flatMap((service) => service.domains))
  for (let mask = 0; mask < 2 ** categories.length; mask += 1) {
    const enabled = Object.fromEntries(categories.map((category, i) => [category.id, Boolean(mask & (1 << i))]))
    for (const strict of [false, true]) {
      const active = getActiveDomains(enabled, strict)
      for (const domain of domains.flatMap((domain) => [domain, `test.${domain}`])) {
        expect(explainDomain(domain, strict, {}, enabled).status === 'blocked', `${domain}, mask ${mask}, strict ${strict}`).toBe(isDomainBlocked(domain, active).blocked)
      }
    }
  }
})
