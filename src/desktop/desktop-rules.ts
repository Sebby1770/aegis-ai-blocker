import { resolveRules, canonicalHost, rulePack } from '../lib/blocklists'
import { matchDomainTrie, trieFor, type DomainTrie } from '../lib/domain-trie'
import type { RulesSettings } from '../lib/rules-storage'

// Hosts files match exact names. Include the common www alias explicitly,
// then reapply allow rules so an alias can never reintroduce an exception.
export function desktopDomains(settings: RulesSettings): string[] {
  const { blocked, allowed } = resolveRules(settings)
  return desktopEntries(blocked, trieFor(allowed))
}

// Reuse the exact same resolved policy as the browser and file previews.
// Keep the sorted output stable for desktop receipts and change reviews.
export function desktopEntries(blocked: Iterable<string>, allow: DomainTrie) {
  const entries = new Set<string>()
  for (const host of blocked) {
    if (host.length > 253 || matchDomainTrie(allow, host)) continue
    entries.add(host)
    if (host.length > 249 || host.startsWith('www.')) continue
    const alias = 'www.' + host
    if (!matchDomainTrie(allow, alias)) entries.add(alias)
  }
  return [...entries].sort()
}

export function checkDesktopDomain(input: string, applied: string[]) {
  const domain = canonicalHost(input)
  if (!domain) return { domain: '', blocked: false, valid: false }
  return { domain, blocked: applied.includes(domain), valid: true }
}

// A hosts-file change affects each exact name separately, including www aliases.
export function compareDesktopRules(installed: string[], selected: string[]) {
  const before = new Set(installed)
  const after = new Set(selected)
  return {
    added: selected.filter((domain) => !before.has(domain)),
    removed: installed.filter((domain) => !after.has(domain)),
    kept: selected.filter((domain) => before.has(domain)),
  }
}

export function desktopPolicyId(settings: RulesSettings) {
  const standard =
    !settings.strictMode &&
    rulePack.categories.every(({ id }) => settings.enabledCategories[id])
  return standard ? 'standard' : settings.activePolicyId
}

export function desktopPolicyName(settings: RulesSettings) {
  const selected = desktopPolicyId(settings)
  return selected === 'standard'
    ? 'Standard'
    : (rulePack.policies.find(({ id }) => id === selected)?.name ??
        'Custom policy')
}
