// The enforcement brain, shared by the background service worker and the unit
// tests. Pure functions, no extension APIs — given the rule pack and the user's
// state, it decides which domains to block and compiles declarativeNetRequest
// (DNR) rules. This mirrors the web app's resolveRules so web, exports and the
// extension can never disagree.

import { canonicalHost } from './hostname.js'
import { normalizeDomains } from './state.js'

export const RESOURCE_TYPES = [
  'main_frame',
  'sub_frame',
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'csp_report',
  'media',
  'websocket',
  'other',
]

const STRICT_NO_AI = 'strict-no-ai'

function findPolicy(pack, activePolicyId) {
  return (
    pack.policies.find((policy) => policy.id === activePolicyId) ??
    pack.policies.find((policy) => policy.id === STRICT_NO_AI) ??
    null
  )
}

// Resolves the effective allow/block domain sets for the current state. A
// policy lists the categories it blocks; strict mode additionally pulls in
// strict-only services. User allow-exceptions always win, so a domain never
// appears in both lists.
export function resolveBlockedDomains(pack, state = {}) {
  const allowDomains = normalizeDomains(state.allowDomains)
  const isAllowed = (domain) => allowDomains.some((allowed) => domain === allowed || domain.endsWith(`.${allowed}`))

  // Paused: enforce nothing, but still honour explicit block-exceptions so a
  // user who paused the pack can keep blocking their own custom domains.
  if (state.paused) {
    const blocked = normalizeDomains(state.blockDomains).filter((domain) => !isAllowed(domain))
    return { blocked, allowed: allowDomains }
  }

  const policy = state.activePolicyId === 'custom'
    ? { block: pack.services.map(s => s.category).filter(key => state.enabledCategories?.[key] !== false), strict: state.strictMode }
    : findPolicy(pack, state.activePolicyId)
  const blockedCategories = policy ? new Set(policy.block) : new Set(pack.services.map((s) => s.category))
  const strict = policy ? policy.strict : true

  const blocked = new Set()
  for (const service of pack.services) {
    if (!blockedCategories.has(service.category)) {
      continue
    }
    if (service.strictOnly && !strict) {
      continue
    }
    for (const domain of service.domains) {
      blocked.add(domain)
    }
  }

  for (const domain of normalizeDomains(state.blockDomains)) {
    blocked.add(domain)
  }

  for (const domain of blocked) {
    if (isAllowed(domain)) blocked.delete(domain)
  }

  return {
    blocked: Array.from(blocked).sort((a, b) => a.localeCompare(b)),
    allowed: allowDomains,
  }
}

// Compiles resolved domains into DNR rules. Block rules carry priority 1; allow
// exceptions carry priority 2 so they override blocks (including subdomains).
export function buildDnrRules({ blocked, allowed }) {
  const rules = []
  let id = 1

  for (const domain of blocked) {
    rules.push({
      id: id++,
      priority: 1,
      action: { type: 'block' },
      condition: { urlFilter: `||${domain}^`, resourceTypes: RESOURCE_TYPES },
    })
  }

  for (const domain of allowed) {
    rules.push({
      id: id++,
      priority: 2,
      action: { type: 'allow' },
      condition: { urlFilter: `||${domain}^`, resourceTypes: RESOURCE_TYPES },
    })
  }

  return rules
}

// The shortest matching suffix explains the winning rule. Evaluate allow rules
// first, exactly as the higher DNR priority does, including for child hosts.
export function inspectPolicy(pack, state, session = null) {
  const resolved = resolveBlockedDomains(pack, state)
  const temporary = new Set(session?.domains)
  if (session && !state.paused) {
    // Add the preset's actual domain rules, never union category switches.
    // A strict preset should not broaden unrelated categories in a custom policy.
    const extra = session.policyId
      ? resolveBlockedDomains(pack, { activePolicyId: session.policyId, allowDomains: state.allowDomains }).blocked
      : []
    const names = [...temporary].filter(host =>
      !resolved.allowed.some(parent => host === parent || host.endsWith('.' + parent)))
    resolved.blocked = [...new Set([...resolved.blocked, ...extra, ...names])].sort((a, b) => a.localeCompare(b))
  }
  const blocked = new Set(resolved.blocked)
  const allowed = new Set(resolved.allowed)
  const custom = new Set(state.blockDomains)
  const sources = new Map()
  for (const service of pack.services) {
    for (const domain of service.domains) sources.set(domain, service)
  }
  function trace(input) {
    const host = canonicalHost(input)
    if (!host) return null
    const labels = host.split('.')
    const parents = labels.slice(0, -1).map((_, i) => labels.slice(i).join('.')).reverse()
    const allow = parents.find(domain => allowed.has(domain))
    const match = allow || parents.find(domain => blocked.has(domain))
    const source = allow ? 'Allow exception' : custom.has(match) ? 'Custom block' : temporary.has(match) ? 'Focus session' : sources.get(match)?.name
    return { host, blocked: !!match && !allow, match, source, inherited: !!match && match !== host }
  }
  const conflicts = []
  for (const key of ['mustWork', 'mustBlock']) {
    for (const host of state[key] ?? []) {
      const result = trace(host)
      if (!result || result.blocked !== (key === 'mustBlock')) conflicts.push({ ...result, key, host })
    }
  }
  return { resolved, trace, conflicts }
}
