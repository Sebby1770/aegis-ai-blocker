import { REMOTE_PACK_URL } from './config.js'
import { buildDnrRules, resolveBlockedDomains } from './enforce.js'
import { fetchValidatedPack, isAcceptableVersion, sanitizePack } from './pack-validate.js'
import { DEFAULT_STATE, normalizeState } from './state.js'

export const REFRESH_ALARM = 'aegis-refresh-pack'
export const RESUME_ALARM = 'aegis-resume-protection'
export const SETTINGS_KEYS = ['activePolicyId', 'paused', 'resumeAt', 'allowDomains', 'blockDomains', 'remotePack']

export async function loadActivePack(api, loadBundled = async () => {
  const response = await fetch(api.runtime.getURL('rules/pack.json'))
  if (!response.ok) throw new Error('Bundled pack unavailable')
  return response.json()
}) {
  const [stored, rawBundled] = await Promise.all([
    api.storage.local.get({ remotePack: null }),
    loadBundled(),
  ])
  const bundled = sanitizePack(rawBundled)
  const remote = sanitizePack(stored.remotePack)
  // An extension update may bundle a newer pack than the old downloaded copy.
  if (remote && (!bundled || isAcceptableVersion(remote.version, bundled.version))) return remote
  if (!bundled) throw new Error('No valid rule pack')
  return bundled
}

// All rule replacements share one queue. An old request can never finish
// after a newer request and silently restore a stale policy.
export function createController(api, { loadBundled, fetchPack = fetchValidatedPack, now = Date.now } = {}) {
  let queue = Promise.resolve()
  const enqueue = (operation) => {
    const result = queue.then(operation)
    queue = result.catch(() => {})
    return result
  }

  async function apply() {
    let rulesApplied = false
    try {
      await api.storage.local.set({ enforcementStatus: 'applying', enforcementError: '' })
      const [pack, stored] = await Promise.all([
        loadActivePack(api, loadBundled),
        api.storage.local.get(DEFAULT_STATE),
      ])
      const state = normalizeState(stored, now())
      if (!pack.policies.some((policy) => policy.id === state.activePolicyId)) {
        state.activePolicyId = pack.policies.find((policy) => policy.id === 'strict-no-ai')?.id ?? ''
      }
      if (stored.paused !== state.paused || stored.resumeAt !== state.resumeAt || stored.activePolicyId !== state.activePolicyId) {
        await api.storage.local.set({ paused: state.paused, resumeAt: state.resumeAt, activePolicyId: state.activePolicyId })
      }
      if (state.paused && state.resumeAt !== null) {
        await api.alarms.create(RESUME_ALARM, { when: state.resumeAt })
      } else {
        await api.alarms.clear(RESUME_ALARM)
      }

      const resolved = resolveBlockedDomains(pack, state)
      const existing = await api.declarativeNetRequest.getDynamicRules()
      // Chrome applies each replacement atomically; on rejection its previous
      // rules remain. Only record a successful snapshot after this resolves.
      await api.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: existing.map((rule) => rule.id),
        addRules: buildDnrRules(resolved),
      })
      rulesApplied = true
      await api.storage.local.set({
        enforcementStatus: 'applied',
        enforcementError: '',
        blockedCount: resolved.blocked.length,
        packVersion: pack.version,
        appliedState: { ...state, appliedAt: new Date(now()).toISOString() },
      })
      // Badge rendering is cosmetic; its failure must not misreport a
      // successfully installed and recorded browser ruleset as rejected.
      await api.action.setBadgeText({ text: state.paused ? 'Ⅱ' : String(resolved.blocked.length) }).catch(() => {})
      await api.action.setBadgeBackgroundColor({ color: state.paused ? '#986619' : '#0d8f83' }).catch(() => {})
      return { ok: true }
    } catch {
      const error = rulesApplied
        ? 'Browser rules were applied, but their status could not be saved. Retry to confirm your settings.'
        : 'Could not apply these settings. Previous browser rules remain in place. Retry to apply your selection.'
      await api.storage.local.set({ enforcementStatus: 'error', enforcementError: error }).catch(() => {})
      await api.action.setBadgeText({ text: '!' }).catch(() => {})
      await api.action.setBadgeBackgroundColor({ color: '#bd4a36' }).catch(() => {})
      return { ok: false, error }
    }
  }

  async function refresh() {
    try {
      await api.storage.local.set({ refreshStatus: 'checking' })
      // Do network I/O outside the rule queue so a slow refresh never delays
      // a pause, resume, or policy change.
      const candidate = await fetchPack(REMOTE_PACK_URL)
      if (!candidate) throw new Error('Invalid remote pack')
      return await enqueue(async () => {
        const current = await loadActivePack(api, loadBundled)
        const checkedAt = new Date(now()).toISOString()
        if (!isAcceptableVersion(candidate.version, current.version) || candidate.version === current.version) {
          await api.storage.local.set({ refreshStatus: 'current', packCheckedAt: checkedAt })
          return { ok: true }
        }
        await api.storage.local.set({ remotePack: candidate, packFetchedAt: checkedAt, packCheckedAt: checkedAt, refreshStatus: 'updated' })
        return apply()
      })
    } catch {
      await api.storage.local.set({ refreshStatus: 'error' }).catch(() => {})
      return { ok: false, error: 'Could not check for updates. Your current rule pack is still available.' }
    }
  }

  return {
    apply: () => enqueue(apply),
    refresh,
    start: async () => {
      // Recreate alarms at startup: browsers do not guarantee they persist.
      await api.alarms.create(REFRESH_ALARM, { periodInMinutes: 360, delayInMinutes: 1 }).catch(() => {})
      return enqueue(apply)
    },
  }
}
