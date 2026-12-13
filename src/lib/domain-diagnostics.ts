import { toValidDomain } from './blocklists'
import { explainDomain, type Explanation } from './explain'
import type { RulesSettings } from './rules-storage'

export const MAX_DIAGNOSTIC_DOMAINS = 100
export type DomainDiagnostic = { input: string; domain: string | null; explanation: Explanation | null }

export function diagnoseDomains(input: string, settings: RulesSettings): { results: DomainDiagnostic[]; omitted: number } {
  const entries = [...new Set(input.split(/[\n,;]+/).map((entry) => entry.trim()).filter(Boolean))]
  const results = entries.slice(0, MAX_DIAGNOSTIC_DOMAINS).map((entry) => {
    const domain = toValidDomain(entry)
    return {
      input: entry,
      domain,
      explanation: domain ? explainDomain(domain, settings.strictMode, {
        allow: settings.allowDomains, block: settings.blockDomains,
      }, settings.enabledCategories) : null,
    }
  })
  return { results, omitted: Math.max(0, entries.length - MAX_DIAGNOSTIC_DOMAINS) }
}
