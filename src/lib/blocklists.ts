import { safariRules } from './safari-rules.mjs'
import { canonicalHost } from '../../extension/hostname.js'
export { canonicalHost }
import rulesData from '../data/ai-services.json'
import { matchDomainTrie, trieFor } from './domain-trie'

export type BreakageRisk = 'low' | 'medium' | 'high'

export type RuleService = {
  name: string
  domains: string[]
  breakageRisk: BreakageRisk
  verified: string
  note?: string
  strictOnly?: boolean
}

export type RuleCategory = {
  id: string
  name: string
  description: string
  color: string
  services: RuleService[]
}

export type Policy = {
  id: string
  name: string
  tagline: string
  space: string
  recommendedFor: string
  block: string[]
  strict: boolean
}

export type RulePack = {
  version: string
  updatedAt: string
  disclaimer: string
  categories: RuleCategory[]
  policies: Policy[]
}

export type ExportFormat = 'adguard' | 'hosts' | 'dnsmasq' | 'plain' | 'safari'

export const rulePack = rulesData as RulePack

export const exportLabels: Record<ExportFormat, string> = {
  adguard: 'AdGuard/uBlock DNS',
  hosts: 'Hosts file',
  dnsmasq: 'dnsmasq',
  plain: 'Plain domains',
  safari: 'Safari content blocker',
}

const header = (name: string) =>
  [
    `# Aegis AI Blocker - ${name}`,
    `# Rule pack: ${rulePack.version}`,
    `# Updated: ${rulePack.updatedAt}`,
    `# ${rulePack.disclaimer}`,
    '',
  ].join('\n')

export function getActiveServices(enabledCategories: Record<string, boolean>, strictMode: boolean) {
  return rulePack.categories.flatMap((category) => {
    if (!enabledCategories[category.id]) {
      return []
    }

    return category.services
      .filter((service) => strictMode || !service.strictOnly)
      .map((service) => ({ ...service, category }))
  })
}

// Sort canonical ASCII hosts by code unit so export fingerprints agree across locales.
export function getActiveDomains(enabledCategories: Record<string, boolean>, strictMode: boolean) {
  return Array.from(
    new Set(
      getActiveServices(enabledCategories, strictMode)
        .flatMap((service) => service.domains)
        .map((domain) => domain.trim().toLowerCase())
        .filter(Boolean),
    ),
  ).sort()
}

export type ResolvedRules = { blocked: string[]; allowed: string[] }

// Presets reuse the same exception lists. Cache only normalized hostnames,
// never the raw addresses. Compare every element so an in-place edit, even
// one that leaves the length unchanged, still goes through validation.
const normalizedLists = new WeakMap<string[], string[]>()
function normalizedDomains(list?: string[]) {
  if (!list?.length) return []
  const saved = normalizedLists.get(list)
  if (saved?.length === list.length && saved.every((host, i) => host === list[i])) return saved
  const names = [...new Set(list.map(normalizeDomain).filter(Boolean))]
  normalizedLists.set(list, names)
  return names
}

// Layers the user's exception lists on top of the active pack domains.
//   blocked = active pack domains + user blockDomains, minus allowed subtrees
//   allowed = the allow exceptions, surfaced separately so export formats that
//             support allow rules (AdGuard, dnsmasq, Safari) can override a
//             broader parent-domain block from the pack.
// Takes a structural shape rather than RulesSettings to avoid importing back
// from rules-storage (which imports values from this module).
export function resolveRules(settings: {
  enabledCategories: Record<string, boolean>
  strictMode: boolean
  allowDomains?: string[]
  blockDomains?: string[]
}): ResolvedRules {
  const base = getActiveDomains(settings.enabledCategories, settings.strictMode)
  const allow = [...normalizedDomains(settings.allowDomains)].sort()
  const blockedSet = new Set([...base, ...normalizedDomains(settings.blockDomains)])
  if (allow.length) {
    // Both lists already contain canonical hostnames. Resolve parent allows
    // against child blocks here so a more specific DNS rule cannot win.
    const exceptions = trieFor(allow)
    for (const domain of blockedSet) {
      if (matchDomainTrie(exceptions, domain)) blockedSet.delete(domain)
    }
  }

  return {
    blocked: Array.from(blockedSet).sort(),
    allowed: allow,
  }
}

export function isDomainBlocked(input: string, domains: string[]) {
  const normalized = canonicalHost(input)

  if (!normalized) {
    return { blocked: false, matchedDomain: '' }
  }

  const matchedDomain = matchDomainTrie(trieFor(domains), normalized)

  return { blocked: Boolean(matchedDomain), matchedDomain }
}

export function normalizeDomain(input: string) {
  return canonicalHost(input, false) ?? ''
}

export function toValidDomain(input: string): string | null {
  return canonicalHost(input, false)
}

// `allowed` are exception domains the user wants permitted even if a broader
// rule would catch them. Formats that support allow rules (AdGuard, dnsmasq,
// Safari) emit explicit exceptions so a parent-domain block is overridden;
// exact-match formats (hosts, plain) already exclude them from `domains`, so
// they only get a documentation note.
export function buildExport(format: ExportFormat, domains: string[], allowed: string[] = []) {
  const allowNote =
    allowed.length > 0
      ? `# ${allowed.length} allow exception${allowed.length === 1 ? '' : 's'} not expressible in this format: ${allowed.join(', ')}\n`
      : ''

  switch (format) {
    case 'adguard': {
      const blocks = domains.map((domain) => `||${domain}^`)
      const allows = allowed.map((domain) => `@@||${domain}^`)
      return `${header('AdGuard/uBlock DNS filters')}${[...blocks, ...allows].join('\n')}\n`
    }
    case 'hosts':
      return `${header('Hosts file')}${allowNote}${domains
        .map((domain) => [`0.0.0.0 ${domain}`, `:: ${domain}`].join('\n'))
        .join('\n')}\n`
    case 'dnsmasq': {
      const blocks = domains.map((domain) => `address=/${domain}/0.0.0.0`)
      // server=/domain/# routes the domain to the default resolver; dnsmasq's
      // most-specific match makes this override a broader address= block.
      const allows = allowed.map((domain) => `server=/${domain}/#`)
      return `${header('dnsmasq')}${[...blocks, ...allows].join('\n')}\n`
    }
    case 'plain':
      return `${header('Plain domains')}${allowNote}${domains.join('\n')}\n`
    case 'safari':
      return safariRules(domains, allowed)
  }
}

export function buildIosProfileGuide(domains: string[], allowed: string[] = []) {
  return [
    'Aegis AI Blocker iOS profile notes',
    '',
    'iOS does not allow ordinary apps to install a system-wide hosts file.',
    'For production, use a Network Extension DNS proxy entitlement or import these domains into a managed DNS blocker such as NextDNS, AdGuard DNS, or a supervised device filter.',
    '',
    'Domains:',
    ...domains,
    ...(allowed.length ? [
      '',
      'Allow exceptions (configure these separately in your DNS blocker):',
      ...allowed,
      '',
      'A plain domain list cannot encode allow exceptions. Use a blocker with an allowlist and check that it overrides parent-domain blocks before relying on this configuration.',
    ] : []),
    '',
  ].join('\n')
}

export function extensionForFormat(format: ExportFormat) {
  return format === 'safari' ? 'json' : 'txt'
}
