import { REMOTE_PACK_URL } from './config.js'
import { buildDnrRules, inspectPolicy } from './enforce.js'
import { sanitizePack } from './pack-validate.js'
import { fetchRelease, sha256, verifyRelease } from './release.js'
import { DEFAULT_STATE, importPolicy, normalizeState } from './state.js'

export const REFRESH_ALARM = 'aegis-refresh-pack'
export const RESUME_ALARM = 'aegis-resume-protection'
export const SETTINGS_KEYS = Object.keys(DEFAULT_STATE)

export async function loadActivePack(api, loadBundled = async () => {
  const response = await fetch(api.runtime.getURL('rules/pack.json'))
  if (!response.ok) throw new Error('Bundled pack unavailable')
  return response.json()
}) {
  const [stored, rawBundled] = await Promise.all([
    api.storage.local.get({ signedRelease: null, releaseCounter: 0, releaseDigest: '' }),
    loadBundled(),
  ])
  const bundled = sanitizePack(rawBundled)
  // Never trust pre-upgrade unsigned remotePack caches. A previously installed
  // signed pack can keep enforcing offline after its distribution deadline.
  if (stored.signedRelease) {
    const cached = await verifyRelease(stored.signedRelease, { installed: true })
    if (cached && cached.meta.counter === stored.releaseCounter && cached.meta.digest === stored.releaseDigest &&
        (!bundled || cached.pack.version > bundled.version)) return cached.pack
  }
  if (!bundled) throw new Error('No valid rule pack')
  return bundled
}

// Chrome can reorder rule fields, resource types and rules on readback. Keep
// every semantic property in the digest so e.g. a narrowed condition fails.
export function canonicalRules(rules) {
  return JSON.stringify([...rules].sort((a, b) => a.id - b.id), (key, value) => {
    if (key === 'resourceTypes' && Array.isArray(value)) return [...value].sort()
    if (key === 'isUrlFilterCaseSensitive' && value === false) return undefined
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
    }
    return value
  })
}

function conflictMessage(conflict) {
  return conflict.key === 'mustWork'
    ? `${conflict.host} must keep working. ${conflict.match} would block it. Review your exceptions.`
    : `${conflict.host} must stay blocked. Review your pause, policy or exceptions.`
}

const savedFields = { ...DEFAULT_STATE, receipt: null, appliedState: null, previousState: null,
  releaseCounter: 0, releaseDigest: '' }

export function createController(api, { loadBundled, fetchPack = fetchRelease, now = Date.now } = {}) {
  let queue = Promise.resolve()
  const enqueue = (operation) => {
    const result = queue.then(operation)
    queue = result.catch(() => {})
    return result
  }
  const dnr = api.declarativeNetRequest
  const local = api.storage.local
  const replace = (current, next) => dnr.updateDynamicRules({
    removeRuleIds: current.map(rule => rule.id), addRules: next,
  })
  const schedule = async state => {
    if (state?.paused && state.resumeAt !== null) await api.alarms.create(RESUME_ALARM, { when: state.resumeAt })
    else await api.alarms.clear(RESUME_ALARM)
  }

  async function apply({ kind = 'change', raw, candidate } = {}) {
    let before, stored, replaced = false, scheduled = false
    let message = 'Review your selection and retry.'
    try {
      const [current, snapshot] = await Promise.all([loadActivePack(api, loadBundled), local.get(savedFields)])
      stored = snapshot
      const pack = candidate?.pack ?? current
      const packDigest = await sha256(JSON.stringify(pack))
      let state = normalizeState(stored, now())
      if (kind === 'import') {
        try { state = importPolicy(raw, pack, state) }
        catch (error) { return { ok: false, error: error instanceof SyntaxError ? 'Choose a valid JSON policy.' : error.message } }
      }
      if (kind === 'undo' || kind === 'discard') {
        const prior = kind === 'undo' ? stored.previousState : stored.appliedState
        if (!prior || prior.packDigest !== packDigest || (prior.paused && prior.resumeAt && prior.resumeAt <= now())) {
          return { ok: false, error: 'This snapshot expired or uses a different pack. Review a new policy instead.' }
        }
        state = normalizeState(prior, now())
      }
      if (state.activePolicyId !== 'custom' && !pack.policies.some(policy => policy.id === state.activePolicyId)) {
        if (candidate) return { ok: false, error: 'This update removed the selected policy.' }
        state.activePolicyId = pack.policies.find(policy => policy.id === 'strict-no-ai')?.id ?? ''
      }
      const { resolved, conflicts } = inspectPolicy(pack, state)
      const onResume = state.paused && inspectPolicy(pack, { ...state, paused: false }).conflicts[0]
      const conflict = conflicts[0] || onResume
      if (conflict) {
        message = (conflicts.length ? '' : 'When the pause ends, ') + conflictMessage(conflict)
        if (kind !== 'change') return { ok: false, error: message }
        throw new Error(message)
      }
      const rules = buildDnrRules(resolved)
      const expected = canonicalRules(rules)
      const digest = await sha256(expected)
      if (kind === 'undo' && stored.previousState.digest !== digest) {
        return { ok: false, error: 'The previous rules cannot be reproduced. Review a new policy instead.' }
      }
      await local.set({ enforcementStatus: 'applying', enforcementError: '' })
      before = await dnr.getDynamicRules()
      await schedule(state)
      scheduled = true
      if (canonicalRules(before) !== expected) {
        await replace(before, rules)
        replaced = true
        if (canonicalRules(await dnr.getDynamicRules()) !== expected) throw new Error('Readback mismatch')
      }
      const changed = stored.receipt?.digest !== digest || stored.receipt?.packDigest !== packDigest ||
        SETTINGS_KEYS.some(key => JSON.stringify(stored.appliedState?.[key]) !== JSON.stringify(state[key]))
      const checkedAt = new Date(now()).toISOString()
      const receipt = {
        revision: (stored.receipt?.revision ?? 0) + Number(changed),
        kind: changed ? kind : stored.receipt.kind, digest, packDigest, packVersion: pack.version, checkedAt,
      }
      const previousState = changed
        ? (stored.appliedState?.packDigest === packDigest ? stored.appliedState : null)
        : stored.previousState
      const extras = {}
      if (candidate) Object.assign(extras, {
        signedRelease: candidate.envelope, releaseCounter: candidate.meta.counter, releaseDigest: candidate.meta.digest,
        packFetchedAt: checkedAt, packCheckedAt: checkedAt, refreshStatus: 'updated',
      })
      // Do not overwrite a newer settings edit that arrived during readback.
      if (kind !== 'change') {
        const latest = await local.get(DEFAULT_STATE)
        if (SETTINGS_KEYS.some(key => JSON.stringify(latest[key]) !== JSON.stringify(stored[key]))) {
          message = 'Settings changed while reviewing. Try again with the latest selection.'
          throw new Error(message)
        }
        Object.assign(extras, state)
      } else {
        for (const key of ['paused', 'resumeAt', 'activePolicyId']) {
          if (stored[key] !== state[key] && (await local.get(DEFAULT_STATE))[key] === stored[key]) extras[key] = state[key]
        }
      }
      await local.set({
        ...extras, enforcementStatus: 'applied', enforcementError: '', receipt, previousState,
        blockedCount: resolved.blocked.length, packVersion: pack.version,
        appliedState: { ...state, digest, packDigest, appliedAt: checkedAt },
      })
      await api.action.setBadgeText({ text: state.paused ? 'Ⅱ' : String(resolved.blocked.length) }).catch(() => {})
      await api.action.setBadgeBackgroundColor({ color: state.paused ? '#986619' : '#0d8f83' }).catch(() => {})
      return { ok: true, receipt }
    } catch {
      let confirmed = false
      try {
        if (scheduled) await schedule(stored.appliedState)
        if (replaced) await replace(await dnr.getDynamicRules(), before)
        const observed = canonicalRules(await dnr.getDynamicRules())
        confirmed = !!stored?.receipt && await sha256(observed) === stored.receipt.digest
      } catch { /* Keep the state explicitly unconfirmed. */ }
      const error = message + (confirmed ? ' Previous rules confirmed.' : ' Browser rule status unconfirmed.')
      await local.set({ enforcementStatus: 'error', enforcementError: error }).catch(() => {})
      await api.action.setBadgeText({ text: '!' }).catch(() => {})
      await api.action.setBadgeBackgroundColor({ color: '#bd4a36' }).catch(() => {})
      return { ok: false, error }
    }
  }

  async function refresh() {
    try {
      await local.set({ refreshStatus: 'checking' })
      // Download outside the queue. Recheck the high-water mark inside it.
      const candidate = await fetchPack(REMOTE_PACK_URL)
      if (!candidate) throw new Error('No verified candidate')
      return await enqueue(async () => {
        const current = await loadActivePack(api, loadBundled)
        const { releaseCounter, releaseDigest } = await local.get(savedFields)
        const { pack, meta } = candidate
        if (meta.expires <= now() || meta.counter < releaseCounter ||
            (meta.counter === releaseCounter && meta.digest !== releaseDigest) ||
            pack.version < current.version ||
            (pack.version === current.version && JSON.stringify(pack) !== JSON.stringify(current))) {
          throw new Error('Rejected release')
        }
        if (pack.version === current.version) {
          await local.set({ refreshStatus: 'current', packCheckedAt: new Date(now()).toISOString(),
            releaseCounter: meta.counter, releaseDigest: meta.digest, signedRelease: candidate.envelope })
          return { ok: true }
        }
        const result = await apply({ kind: 'release', candidate })
        if (!result.ok) await local.set({ refreshStatus: 'error' })
        return result
      })
    } catch {
      await local.set({ refreshStatus: 'error' }).catch(() => {})
      return { ok: false, error: 'Could not verify this update. The current rule pack is retained.' }
    }
  }

  return {
    apply: () => enqueue(() => apply()),
    undo: () => enqueue(() => apply({ kind: 'undo' })),
    discard: () => enqueue(() => apply({ kind: 'discard' })),
    importPolicy: raw => enqueue(() => apply({ kind: 'import', raw })),
    refresh,
    start: async () => {
      await api.alarms.create(REFRESH_ALARM, { periodInMinutes: 360, delayInMinutes: 1 }).catch(() => {})
      return enqueue(() => apply())
    },
  }
}
