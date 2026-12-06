import { resolveRules, toValidDomain } from '../lib/blocklists'
import type { RulesSettings } from '../lib/rules-storage'

// Hosts files match exact names. Include the common www alias explicitly,
// then reapply allow rules so an alias can never reintroduce an exception.
export function desktopDomains(settings: RulesSettings): string[] {
  const { blocked, allowed } = resolveRules(settings)
  return [
    ...new Set(
      blocked.flatMap((domain) =>
        domain.startsWith('www.') ? [domain] : [domain, `www.${domain}`],
      ),
    ),
  ]
    .filter(
      (domain) =>
        domain.length <= 253 &&
        !allowed.some(
          (allow) => domain === allow || domain.endsWith(`.${allow}`),
        ),
    )
    .sort()
}

export function checkDesktopDomain(input: string, applied: string[]) {
  const trimmed = input.trim()
  if (!toValidDomain(trimmed))
    return { domain: '', blocked: false, valid: false }
  // Unlike the web's suffix matcher, retain www for an exact hosts lookup.
  const domain = new URL(
    trimmed.includes('://') ? trimmed : `https://${trimmed}`,
  ).hostname.toLowerCase()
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
