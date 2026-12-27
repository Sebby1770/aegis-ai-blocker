import { compileImpact } from '../lib/impact'
import { parsePolicyBackup, type PolicyImport } from '../lib/policy-backup'
import type { RulesSettings } from '../lib/rules-storage'
import { compareDesktopRules, desktopDomains } from './desktop-rules'

export const MAX_DESKTOP_ENTRIES = 2000

export function readDesktopBackup(raw: string) {
  const backup = parsePolicyBackup(raw)
  if (desktopDomains(backup.settings).length > MAX_DESKTOP_ENTRIES) {
    throw new Error(
      'This policy exceeds 2,000 desktop hostnames including www aliases. Reduce its blocks and export again.',
    )
  }
  return backup
}

export function mergeDesktopChecks(current: RulesSettings, incoming: RulesSettings) {
  const merged = (kind: 'mustWork' | 'mustBlock') => [
    ...new Set([...(current[kind] ?? []), ...(incoming[kind] ?? [])]),
  ]
  // Keep opposing goals visible. Dropping either can silently weaken the
  // recipient's requirements. A conflict prevents Apply until resolved.
  return {
    ...incoming,
    mustWork: merged('mustWork'),
    mustBlock: merged('mustBlock'),
  }
}

export function previewDesktopBackup(current: RulesSettings, backup: PolicyImport) {
  const settings = mergeDesktopChecks(current, backup.settings)
  const compiled = compileImpact(settings)
  const checks = compiled.check('desktop')
  return {
    settings,
    checks,
    conflicts: checks.filter((check) => check.verdict !== 'pass'),
    changes: compareDesktopRules(desktopDomains(current), [...compiled.desktop]),
    count: compiled.desktop.size,
  }
}
