import { toValidDomain } from './pack-validate.js'

export const DEFAULT_STATE = {
  activePolicyId: 'strict-no-ai',
  paused: false,
  resumeAt: null,
  allowDomains: [],
  blockDomains: [],
}

export const MAX_EXCEPTIONS = 500

export function normalizeDomains(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.slice(0, MAX_EXCEPTIONS).map(toValidDomain).filter(Boolean))]
}

// Legacy indefinite pauses remain valid. A timed pause expires even if the
// browser slept through its alarm or the service worker was restarted.
export function normalizeState(stored = {}, now = Date.now()) {
  const resumeAt = Number.isFinite(stored.resumeAt) && stored.resumeAt > 0 ? stored.resumeAt : null
  const paused = stored.paused === true && (resumeAt === null || resumeAt > now)
  const allowDomains = normalizeDomains(stored.allowDomains)
  const allowed = new Set(allowDomains)
  return {
    activePolicyId: typeof stored.activePolicyId === 'string' ? stored.activePolicyId : DEFAULT_STATE.activePolicyId,
    paused,
    resumeAt: paused ? resumeAt : null,
    allowDomains,
    blockDomains: normalizeDomains(stored.blockDomains).filter((domain) => !allowed.has(domain)),
  }
}
