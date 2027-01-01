import safariCatalog from '../../rules/generated/safari.json'
import { describe, expect, it } from 'vitest'
import {
  buildExport,
  canonicalHost,
  extensionForFormat,
  getActiveDomains,
  getActiveServices,
  isDomainBlocked,
  normalizeDomain,
  resolveRules,
  rulePack,
} from './blocklists'

const allEnabled = Object.fromEntries(rulePack.categories.map((category) => [category.id, true]))
const noneEnabled = Object.fromEntries(rulePack.categories.map((category) => [category.id, false]))

describe('normalizeDomain', () => {
  it('strips protocol, path, casing, and www', () => {
    expect(normalizeDomain('https://www.ChatGPT.com/some/path?q=1')).toBe('chatgpt.com')
    expect(normalizeDomain('claude.ai')).toBe('claude.ai')
    expect(normalizeDomain('  HTTP://Perplexity.AI  ')).toBe('perplexity.ai')
  })

  it('never expands an ambiguous exception across repeated imports', () => {
    const host = 'www.www.example.org'
    expect(canonicalHost(host)).toBe(host)
    expect(normalizeDomain('https://WWW.www.example.org/')).toBe('')
    const alias = normalizeDomain('www.example.org')
    expect(normalizeDomain(alias)).toBe(alias)
  })

  it('returns empty string for empty input', () => {
    expect(normalizeDomain('')).toBe('')
    expect(normalizeDomain('   ')).toBe('')
  })
})

describe('isDomainBlocked', () => {
  const domains = ['openai.com', 'claude.ai']

  it('matches exact domains and subdomains', () => {
    expect(isDomainBlocked('openai.com', domains).blocked).toBe(true)
    expect(isDomainBlocked('docs.openai.com', domains).blocked).toBe(true)
    expect(isDomainBlocked('https://claude.ai/new', domains).blocked).toBe(true)
  })

  it('does not match lookalike suffixes', () => {
    expect(isDomainBlocked('notopenai.com', domains).blocked).toBe(false)
    expect(isDomainBlocked('claude.ai.evil.com', domains).blocked).toBe(false)
  })

  it('keeps explicit www matches separate from a bare parent', () => {
    const aliases = ['www.example.org']
    expect(isDomainBlocked('https://WWW.example.org:8080/home', aliases).blocked).toBe(true)
    expect(isDomainBlocked('example.org', aliases).blocked).toBe(false)
  })

  it('reports the matched domain', () => {
    expect(isDomainBlocked('api.openai.com', domains).matchedDomain).toBe('openai.com')
  })
})

describe('getActiveDomains', () => {
  it('returns a sorted, deduplicated list', () => {
    const domains = getActiveDomains(allEnabled, false)
    expect(domains.length).toBeGreaterThan(0)
    expect(domains).toEqual([...new Set(domains)].sort((a, b) => a.localeCompare(b)))
  })

  it('returns nothing when all categories are off', () => {
    expect(getActiveDomains(noneEnabled, true)).toEqual([])
  })

  it('strict mode adds strict-only services', () => {
    const defaultCount = getActiveDomains(allEnabled, false).length
    const strictCount = getActiveDomains(allEnabled, true).length
    expect(strictCount).toBeGreaterThan(defaultCount)
  })

  it('strict-only services are excluded by default', () => {
    const services = getActiveServices(allEnabled, false)
    expect(services.every((service) => !service.strictOnly)).toBe(true)
  })
})

describe('repeated policy resolution', () => {
  it('revalidates edited exception arrays and never exposes a cached list to callers', () => {
    const draft = {
      enabledCategories: noneEnabled,
      strictMode: false,
      allowDomains: ['work.test', 'a.test'],
      blockDomains: ['x.work.test', 'x.new.test', 'x.a.test'],
    }
    const first = resolveRules(draft)
    expect(first).toEqual({ blocked: ['x.new.test'], allowed: ['a.test', 'work.test'] })
    first.allowed.pop()
    first.blocked.push('accident.test')
    expect(resolveRules(draft)).toEqual({ blocked: ['x.new.test'], allowed: ['a.test', 'work.test'] })
    expect(draft.allowDomains).toEqual(['work.test', 'a.test'])

    draft.allowDomains[0] = 'https://WWW.New.test:443/path?private=1'
    draft.blockDomains[2] = 'https://u:p@other.test'
    expect(resolveRules(draft)).toEqual({ blocked: ['x.work.test'], allowed: ['a.test', 'new.test'] })
    draft.allowDomains.splice(0)
    draft.blockDomains.push('WWW.BÜCHER.DE', 'x.work.test')
    expect(resolveRules(draft)).toEqual({
      blocked: ['x.new.test', 'x.work.test', 'xn--bcher-kva.de'],
      allowed: [],
    })
  })
})

describe('buildExport', () => {
  const domains = ['chatgpt.com', 'claude.ai']

  it('builds AdGuard rules', () => {
    const output = buildExport('adguard', domains)
    expect(output).toContain('||chatgpt.com^')
    expect(output).toContain('||claude.ai^')
  })

  it('builds hosts entries for IPv4 and IPv6', () => {
    const output = buildExport('hosts', domains)
    expect(output).toContain('0.0.0.0 chatgpt.com')
    expect(output).toContain(':: chatgpt.com')
  })

  it('builds dnsmasq addresses', () => {
    expect(buildExport('dnsmasq', domains)).toContain('address=/claude.ai/0.0.0.0')
  })

  it('builds plain domain lists', () => {
    expect(buildExport('plain', domains)).toContain('chatgpt.com\nclaude.ai')
  })

  it('builds valid Safari content blocker JSON with escaped dots', () => {
    const output = buildExport('safari', domains)
    const parsed = JSON.parse(output) as Array<{
      trigger: { 'url-filter': string }
      action: { type: string }
    }>

    expect(parsed).toHaveLength(2)
    const matcher = new RegExp(parsed[0]!.trigger['url-filter'])
    expect(matcher.test('https://chatgpt.com:8443/')).toBe(true)
    expect(matcher.test('http://sub.chatgpt.com:8080/path')).toBe(true)
    expect(matcher.test('https://chatgpt.com.example:8443/')).toBe(false)
    expect(parsed[0]!.action.type).toBe('block')
    expect(parsed[0]!.trigger['url-filter']).toContain('chatgpt\\.com')
  })

  it('maps formats to file extensions', () => {
    expect(extensionForFormat('safari')).toBe('json')
    expect(extensionForFormat('adguard')).toBe('txt')
  })
})

it('uses the Safari grammar, anchoring hostnames and honoring portable allow exceptions', () => {
 const rules=JSON.parse(buildExport('safari',['example.com'],['api.example.com'])) as {trigger:{'url-filter':string},action:{type:string}}[]
 function blocked(input:string) {
  return rules.filter(({trigger})=>new RegExp(trigger['url-filter'],'i').test(new URL(input).href)).at(-1)?.action.type==='block'
 }
 for(const rule of rules)expect(rule.trigger['url-filter']).not.toMatch(/[|$]/)
 for(const input of ['https://example.com','https://a.b.example.com.:8443','http://user:pass@example.com'])expect(blocked(input),input).toBe(true)
 for(const input of ['https://api.example.com','https://sub.api.example.com/','https://notexample.com','https://evil.example/path/example.com/','https://other.example?x=.example.com/','https://example.com@other.example','https://example.com.evil.example/'])expect(blocked(input),input).toBe(false)
})

it('ships the same compiled Safari patterns in the web export and catalog',()=>{
 expect(JSON.parse(buildExport('safari',getActiveDomains(allEnabled,false)))).toEqual(safariCatalog)
})

it('emits a passive WebKit list when no websites are selected',()=>{
 expect(JSON.parse(buildExport('safari',[]))).toEqual([{trigger:{'url-filter':'.*'},action:{type:'ignore-previous-rules'}}])
})
