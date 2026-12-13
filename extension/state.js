import { canonicalHost } from './hostname.js'

export const DEFAULT_STATE = {
  activePolicyId: 'strict-no-ai',
  enabledCategories: {},
  strictMode: false,
  paused: false,
  resumeAt: null,
  allowDomains: [],
  blockDomains: [],
  mustWork: [],
  mustBlock: [],
}

export const MAX_EXCEPTIONS = 500

export function normalizeDomains(value, preserveWWW = false) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.slice(0, MAX_EXCEPTIONS).map(entry => canonicalHost(entry, preserveWWW)).filter(Boolean))]
}

// Legacy indefinite pauses remain valid. Timed pauses expire after sleep.
export function normalizeState(stored = {}, now = Date.now()) {
  const resumeAt = Number.isFinite(stored.resumeAt) && stored.resumeAt > 0 ? stored.resumeAt : null
  const paused = stored.paused === true && (resumeAt === null || resumeAt > now)
  const allowDomains = normalizeDomains(stored.allowDomains)
  const allowed = new Set(allowDomains)
  const custom = stored.activePolicyId === 'custom'
  return {
    activePolicyId: typeof stored.activePolicyId === 'string' ? stored.activePolicyId : DEFAULT_STATE.activePolicyId,
    enabledCategories: custom ? Object.fromEntries(Object.entries(stored.enabledCategories ?? {})
      .filter(([key, value]) => typeof value === 'boolean' && /^[a-z0-9_-]{1,40}$/.test(key)).sort()) : {},
    strictMode: custom && stored.strictMode === true,
    paused,
    resumeAt: paused ? resumeAt : null,
    allowDomains,
    blockDomains: normalizeDomains(stored.blockDomains).filter((domain) => !allowed.has(domain)),
    mustWork: normalizeDomains(stored.mustWork, true),
    mustBlock: normalizeDomains(stored.mustBlock, true),
  }
}

// Never silently truncate requirements or reinterpret an older policy against
// new categories. An explicit review in the web app can migrate an old backup.
export function importPolicy(raw, pack, localState = {}) {
  if (new TextEncoder().encode(raw).length > 262144) throw new Error('Choose a policy smaller than 256 KiB.')
  const document = JSON.parse(raw)
  const settings = document?.settings
  if (document?.kind !== 'aegis-policy' || document.version !== 1 || !settings ||
      typeof settings.strictMode !== 'boolean' || !settings.enabledCategories ||
      typeof settings.enabledCategories !== 'object' || Array.isArray(settings.enabledCategories)) {
    throw new Error('Choose a v1 Aegis policy file.')
  }
  if (document.rulePackVersion !== pack.version) throw new Error('Rule pack versions differ. Review and export the policy again with this version.')
  const categories = new Set(pack.services.map(service => service.category))
  if (Object.keys(settings.enabledCategories).length !== categories.size ||
      [...categories].some(key => typeof settings.enabledCategories[key] !== 'boolean')) {
    throw new Error('The policy categories do not match this rule pack.')
  }
  const preset = pack.policies.find(p => p.id === settings.activePolicyId)
  if (settings.activePolicyId !== 'custom' && (!preset || preset.strict !== settings.strictMode ||
      [...categories].some(key => settings.enabledCategories[key] !== preset.block.includes(key)))) {
    throw new Error('This preset has changed. Check the category choices in Aegis.')
  }
  const next = normalizeState({ ...settings, paused: false })
  for (const key of ['allowDomains', 'blockDomains', 'mustWork', 'mustBlock']) {
    if (key.startsWith('must') && settings[key] === undefined) continue
    if (!Array.isArray(settings[key]) || settings[key].length !== next[key].length ||
        settings[key].some((entry, i) => next[key][i] !== entry)) {
      throw new Error('Resolve invalid, overlapping or duplicate hosts first. Each list can have up to 500 entries.')
    }
  }
  for (const key of ['mustWork', 'mustBlock']) {
    next[key] = [...new Set([...normalizeDomains(localState[key], true), ...next[key]])]
    if (next[key].length > MAX_EXCEPTIONS) throw new Error('Review your local requirements first. This import exceeds 500 entries.')
  }
  return next
}
