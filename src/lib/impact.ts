import { desktopEntries } from '../desktop/desktop-rules'
import { canonicalHost, resolveRules, rulePack, type ExportFormat } from './blocklists'
import { matchDomainTrie, trieFor } from './domain-trie'
import type { RulesSettings } from './rules-storage'

export const destinations = {
  browser:
    'Chromium matches hostnames and subdomains. Allow exceptions override matching blocks in this extension only.',
  desktop:
    'Mac and Windows match exact names and explicit www aliases. Other resolvers can bypass the hosts file.',
  hosts: 'The exported hosts file matches only listed names. It does not add www aliases.',
  plain:
    'The receiving app decides whether subdomains match. This file cannot carry allow exceptions.',
  safari:
    'For supported HTTP and HTTPS requests only. Requires an installed, compatible content blocker.',
  dnsmasq:
    'For clients using this DNS resolver. Check both IPv4 and IPv6 and any other configured upstream routes.',
  adguard:
    'For compatible filter engines using domain and exception rules. Check the imported rules in your blocker.',
} as const
export type Target = 'browser' | 'desktop' | ExportFormat
export type Requirement = 'mustWork' | 'mustBlock'
export const catalog = rulePack.categories.flatMap((category) =>
  category.services.flatMap((service) =>
    service.domains.map((host) => ({
      host,
      service: service.name,
      category: category.name,
      id: category.id + '/' + host,
      risk: service.breakageRisk,
      reviewed: service.verified,
    })),
  ),
)
const sources = new Map(catalog.map((item) => [item.host, item]))

export function compileImpact(settings: RulesSettings) {
  const { blocked, allowed } = resolveRules(settings)
  const allow = trieFor(allowed)
  const deny = trieFor(blocked)
  const exact = new Set(blocked)
  const custom = new Set(settings.blockDomains)
  // Browser-only previews such as a scheduled week never need to expand or
  // sort the desktop aliases. Use the resolved snapshot if a caller asks later.
  let desktop: Set<string> | undefined
  const desktopSet = () => (desktop ??= new Set(desktopEntries(exact, allow)))
  let differences: typeof catalog | undefined
  // Policy Lab checks the same hostname across seven targets in succession.
  // Keep only the previous canonical hostname and its target-independent rules.
  let previous: { host: string; exception: string; parent: string } | undefined
  function lookup(input: string) {
    if (previous && input === previous.host) return previous
    const host = canonicalHost(input)
    if (!host) throw new Error('Enter a valid hostname or HTTP(S) address.')
    previous = {
      host,
      exception: matchDomainTrie(allow, host),
      parent: matchDomainTrie(deny, host),
    }
    return previous
  }
  function trace(input: string, target: Target) {
    const { host, exception, parent } = lookup(input)
    const isExact = target === 'desktop' || target === 'hosts'
    const matched =
      target === 'desktop'
        ? desktopSet().has(host)
        : target === 'hosts'
          ? exact.has(host)
          : !!parent && !exception
    const rule = matched
      ? isExact
        ? exact.has(host)
          ? host
          : host.replace(/^www\./, '')
        : parent
      : ''
    const source = sources.get(rule)
    const reason = matched
      ? (rule === host ? 'Direct match' : isExact ? 'Explicit www alias' : 'Inherited block') +
        ' · ' +
        rule
      : exception
        ? 'Allowed by your exception for ' + exception
        : isExact && parent
          ? 'No exact entry. The parent ' + parent + ' only covers its listed names.'
          : 'No matching rule in this policy.'
    return {
      host,
      target,
      blocked: matched,
      rule,
      exception,
      reason,
      source: custom.has(rule) ? 'Custom block' : source?.service,
      risk: source?.risk,
      id: source?.id,
      unsupported: target === 'plain' || (target === 'dnsmasq' && matched),
    }
  }
  function check(target: Target) {
    return (['mustWork', 'mustBlock'] as const).flatMap((kind) =>
      (settings[kind] ?? []).map((host) => {
        const outcome = trace(host, target)
        return {
          ...outcome,
          kind,
          verdict: outcome.unsupported
            ? 'unsupported'
            : outcome.blocked === (kind === 'mustBlock')
              ? 'pass'
              : 'conflict',
        }
      }),
    )
  }
  return {
    trace,
    check,
    get differences() {
      return (differences ??= catalog.filter(
        ({ host }) => trace(host, 'browser').blocked !== desktopSet().has(host),
      ))
    },
    blocked,
    allowed,
    get desktop() {
      return desktopSet()
    },
  }
}

export function sharingCopy(settings: RulesSettings): RulesSettings {
  // Allowlist fields so context objects, local tests and future private data cannot leak.
  const {
    enabledCategories,
    activePolicyId,
    strictMode,
    exportFormat,
    allowDomains,
    blockDomains,
  } = settings
  return { enabledCategories, activePolicyId, strictMode, exportFormat, allowDomains, blockDomains }
}

export function impactReport(settings: RulesSettings, target: Target) {
  const compiled = compileImpact(settings)
  return {
    kind: 'aegis-local-preview',
    pack: rulePack.version,
    target,
    evidence: 'Predicted rules only. No installation or network checks.',
    differences: compiled.differences.length,
    checks: compiled
      .check(target)
      .map(({ kind, verdict }, index) => ({ id: index + 1, kind, verdict })),
  }
}
