import { managePass, PASS_ALARM } from './pass.js'
import { REMOTE_PACK_URL } from './config.js'
import { buildDnrRules, inspectPolicy } from './enforce.js'
import { sanitizePack } from './pack-validate.js'
import { fetchRelease, sha256, verifyRelease } from './release.js'
import { inspectWeek, readSchedule, scheduledState, scheduleWindow } from './schedule.js'
import { readSession, updateSession } from './session.js'
import { prepareSpace, staleReview } from './spaces.js'
import { editRoutines } from './routines.js'
import { DEFAULT_STATE, importPolicy, normalizeState } from './state.js'

export const REFRESH_ALARM = 'aegis-refresh-pack'
export const RESUME_ALARM = 'aegis-resume-protection'
export const SCHEDULE_ALARM = 'aegis-schedule'
export const SESSION_ALARM = 'aegis-focus-session'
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

const savedFields = { ...DEFAULT_STATE, passEndsAt: null, receipt: null, appliedState: null, previousState: null,
  releaseCounter: 0, releaseDigest: '', focusSchedule: null, weeklyTemplate: null, focusSession: null, enforcementStatus: '', enforcementError: '' }

export function createController(api, { loadBundled, fetchPack = fetchRelease, now = Date.now, paired } = {}) {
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
  const updateAlarms = async (state, window, session, retry = false) => {
    // A repeating backstop catches timezone changes and retries a missed or
    // failed boundary. It is removed when the user turns scheduling off.
    if (window.next) await api.alarms.create(SCHEDULE_ALARM, {
      when: Math.min(window.next, now() + (retry ? 1 : 30) * 60000), periodInMinutes: 30,
    })
    else await api.alarms.clear(SCHEDULE_ALARM)
    if (state?.paused && state.resumeAt !== null) await api.alarms.create(RESUME_ALARM, { when: state.resumeAt })
    else await api.alarms.clear(RESUME_ALARM)
    // A repeating alarm retries a failed expiry even when the popup is closed.
    // Only retry in a minute if rollback restored an already expired session.
    if (session) await api.alarms.create(SESSION_ALARM, {
      when: session.endsAt > now() ? session.endsAt : now() + 60_000, periodInMinutes: 1,
    })
    else await api.alarms.clear(SESSION_ALARM)
  }

  const apply = managePass(api, {
    now, canonicalRules, paired, loadPack: () => loadActivePack(api, loadBundled),
  }, applyPolicy)

  async function applyPolicy({ kind = 'change', raw, candidate, clock = false, revision } = {}) {
    let before, stored, replaced = false, scheduled = false
    let message = 'Review your selection and retry.'
    try {
      const [current, snapshot] = await Promise.all([loadActivePack(api, loadBundled), local.get(savedFields)])
      stored = snapshot
      const currentRevision = kind === 'schedule' ? stored.receipt?.revision ?? null : stored.receipt?.revision
      if (revision !== undefined && revision !== currentRevision)
        return { ok: false, error: 'Browser rules changed. Review the policy again before applying.' }
      if (stored.passEndsAt) await api.alarms.clear(PASS_ALARM)
      const pack = candidate?.pack ?? current
      const packDigest = await sha256(JSON.stringify(pack))
      const at = now()
      // A pending, rejected edit must not strand a previously confirmed
      // schedule after sleep. Keep that draft and its error for the popup.
      const confirmed = stored.appliedState?.normal ?? stored.appliedState
      let base = normalizeState(stored, at)
      const ending = kind === 'session' && raw?.action === 'end'
      const pending = (clock || ending) && stored.enforcementStatus === 'error' && confirmed &&
        JSON.stringify(normalizeState(confirmed, at)) !== JSON.stringify(base)
      if (pending) base = normalizeState(confirmed, at)
      let session
      try {
        // End is also the recovery path for a damaged timer or a preset
        // removed by a newer bundled pack. Never trust a popup's deadline.
        if (ending && stored.focusSession && raw.endsAt === stored.focusSession.endsAt) {
          session = null
        } else {
          session = readSession(stored.focusSession, pack, at)
          if (kind === 'session') session = updateSession(raw, session, pack, at)
        }
      } catch (error) {
        if (kind !== 'change') return { ok: false, error: error.message }
        message = error.message
        throw error
      }
      const sessionChanged = kind === 'session' || (!!stored.focusSession && !session)
      if (session && ['schedule', 'import', 'space', 'undo'].includes(kind)) {
        return { ok: false, error: 'End your focus session first.' }
      }
      let plan, space
      try {
        if (kind === 'space') {
          space = await prepareSpace(raw?.file, pack, stored, at)
          if (raw.key !== space.key) return { ok: false, error: staleReview }
          base = space.base
          plan = space.plan
        } else plan = readSchedule(kind === 'schedule' ? raw : stored.focusSchedule, pack)
      } catch (error) {
        if (kind !== 'change') return { ok: false, error: error.message }
        message = error.message
        throw error
      }
      if (plan && (kind === 'import' || kind === 'undo')) {
        return { ok: false, error: 'Turn off the weekly schedule before importing or undoing a policy.' }
      }
      if (kind === 'import') {
        try { base = importPolicy(raw, pack, base) }
        catch (error) { return { ok: false, error: error instanceof SyntaxError ? 'Choose a valid JSON policy.' : error.message } }
      }
      if (kind === 'undo' || kind === 'discard') {
        const prior = kind === 'undo' ? stored.previousState : confirmed
        if (!prior || prior.packDigest !== packDigest || (prior.paused && prior.resumeAt && prior.resumeAt <= now())) {
          return { ok: false, error: 'This snapshot expired or uses a different pack. Review a new policy instead.' }
        }
        base = normalizeState(prior, at)
      }
      if (base.activePolicyId !== 'custom' && !pack.policies.some(policy => policy.id === base.activePolicyId)) {
        if (candidate) return { ok: false, error: 'This update removed the selected policy.' }
        base.activePolicyId = pack.policies.find(policy => policy.id === 'strict-no-ai')?.id ?? ''
      }
      if (session && base.paused) {
        message = 'Resume protection to start a focus session. End a running session before pausing.'
        if (kind !== 'change') return { ok: false, error: message }
        throw new Error(message)
      }
      const window = scheduleWindow(plan, at)
      const state = window.active && !base.paused ? scheduledState(base, window.current) : base
      // Preflight the whole week, including inactive windows and manual pauses.
      const normal = inspectPolicy(pack, { ...base, paused: false })
      const week = inspectWeek(plan, entry => inspectPolicy(pack, scheduledState(base, entry)))
      const during = window.active && week[plan.windows.indexOf(window.current)]
      const paused = base.paused ? inspectPolicy(pack, base) : null
      // Normal and scheduled policies must pass on their own after expiry.
      // Additional session blocks can only create mustWork conflicts, so
      // checking the union with the current policy covers every time window.
      const focused = session && inspectPolicy(pack, state, session)
      const { resolved } = focused || paused || (window.active ? during : normal)
      if (focused && session.domains.some(host => !focused.trace(host).blocked)) {
        message = 'An allow exception covers a session site. Remove that site or review your exceptions.'
        if (kind !== 'change') return { ok: false, error: message }
        throw new Error(message)
      }
      const issue = week.findIndex(result => result.conflicts.length)
      const conflict = paused?.conflicts[0] || normal.conflicts[0] || week[issue]?.conflicts[0] || focused?.conflicts[0]
      if (conflict) {
        const context = paused?.conflicts[0] ? 'While paused' : normal.conflicts[0]
          ? (plan ? 'Normal policy' : base.paused ? 'When the pause ends' : '') : issue >= 0
            ? 'Scheduled policy · Window ' + (issue + 1) : 'Focus session'
        message = (context ? context + ' · ' : '') + conflictMessage(conflict)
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
      if (space && await sha256(canonicalRules(before)) !== stored.receipt.digest) {
        message = 'The installed rules changed. Retry to check them before importing.'
        throw Error(message)
      }
      scheduled = true
      await updateAlarms(base, window, session)
      if (canonicalRules(before) !== expected) {
        await replace(before, rules)
        replaced = true
        if (canonicalRules(await dnr.getDynamicRules()) !== expected) throw new Error('Readback mismatch')
      }
      const baseChanged = SETTINGS_KEYS.some(key => JSON.stringify(confirmed?.[key]) !== JSON.stringify(base[key]))
      // Chromium may reorder object properties on a storage round trip.
      let priorPlan = null, planChanged = false
      if (kind === 'schedule' || space) {
        try {
          priorPlan = readSchedule(stored.focusSchedule, pack)
          planChanged = JSON.stringify(priorPlan) !== JSON.stringify(plan)
        } catch {
          // A broken stored plan must still be repairable or removable.
          planChanged = true
        }
      }
      const changed = stored.receipt?.digest !== digest || stored.receipt?.packDigest !== packDigest ||
        baseChanged || planChanged || sessionChanged ||
        SETTINGS_KEYS.some(key => JSON.stringify(stored.appliedState?.[key]) !== JSON.stringify(state[key]))
      const checkedAt = new Date(now()).toISOString()
      const receipt = {
        revision: (stored.receipt?.revision ?? 0) + Number(changed),
        kind: !changed ? stored.receipt.kind : stored.passEndsAt ? 'pass' : sessionChanged ? 'session' : space ? 'import'
          : plan && !baseChanged && kind === 'change' ? 'schedule' : kind,
        digest, packDigest, packVersion: pack.version, checkedAt,
      }
      // Clock changes are not user edits. Never offer a scheduled preset as
      // the normal policy to restore or fabricate a digest for an idle base.
      // A policy-only undo cannot restore a space's schedule. The popup
      // offers a reviewed restore of both parts until it closes.
      const previousState = space || stored.appliedState?.packDigest !== packDigest ? null
        : baseChanged ? (stored.appliedState?.normal ? null : stored.appliedState) : stored.previousState
      // Commit the legacy migration only after verifying installed rules.
      // A disabled plan is a template only, ignored by every enforcement path.
      const extras = kind === 'schedule' || space
        ? { focusSchedule: plan, weeklyTemplate: plan ? null : priorPlan ?? stored.weeklyTemplate }
        : plan && !stored.focusSchedule.version ? { focusSchedule: plan } : {}
      if (sessionChanged) extras.focusSession = session
      if (candidate) Object.assign(extras, {
        signedRelease: candidate.envelope, releaseCounter: candidate.meta.counter, releaseDigest: candidate.meta.digest,
        packFetchedAt: checkedAt, packCheckedAt: checkedAt, refreshStatus: 'updated',
      })
      // Do not overwrite a newer settings edit that arrived during readback.
      if (kind !== 'change') {
        const latest = await local.get(space ? savedFields : DEFAULT_STATE)
        if (space) {
          const end = now()
          if (['focusSchedule', 'weeklyTemplate', 'focusSession', 'passEndsAt', 'receipt'].some(
            key => JSON.stringify(stored[key]) !== JSON.stringify(latest[key])) ||
            scheduleWindow(priorPlan, end).next !== space.priorSlot.next ||
            scheduleWindow(plan, end).next !== space.slot.next ||
            normalizeState(stored, end).paused !== space.prior.paused) {
            message = staleReview
            throw Error(message)
          }
        }
        if (SETTINGS_KEYS.some(key => JSON.stringify(latest[key]) !== JSON.stringify(stored[key]))) {
          message = 'Settings changed while reviewing. Try again with the latest selection.'
          throw new Error(message)
        }
        if (!pending) Object.assign(extras, base)
      } else if (!pending) {
        for (const key of ['paused', 'resumeAt', 'activePolicyId']) {
          if (stored[key] !== base[key] && (await local.get(DEFAULT_STATE))[key] === stored[key]) extras[key] = base[key]
        }
      }
      await local.set({
        ...extras, passEndsAt: null, enforcementStatus: pending ? 'error' : 'applied',
        enforcementError: pending ? stored.enforcementError : '', receipt, previousState,
        blockedCount: resolved.blocked.length, packVersion: pack.version,
        appliedState: { ...state, digest, packDigest, appliedAt: checkedAt,
          ...((plan || session) && { normal: { ...base, packDigest }, nextChange: window.next }),
          ...(session && { sessionEndsAt: session.endsAt }) },
      })
      await api.action.setBadgeText({ text: pending ? '!' : state.paused ? 'Ⅱ' : String(resolved.blocked.length) }).catch(() => {})
      await api.action.setBadgeBackgroundColor({ color: state.paused ? '#986619' : '#0d8f83' }).catch(() => {})
      return { ok: true, receipt }
    } catch {
      let confirmed = false
      try {
        if (replaced) await replace(await dnr.getDynamicRules(), before)
        const observed = canonicalRules(await dnr.getDynamicRules())
        confirmed = !!stored?.receipt && await sha256(observed) === stored.receipt.digest
      } catch { /* Keep the state explicitly unconfirmed. */ }
      if (scheduled) {
        try {
          await updateAlarms(stored.appliedState, scheduleWindow(stored.focusSchedule, now()), stored.focusSession, true)
        } catch { message += ' Schedule timing unconfirmed. Reopen the popup to retry.' }
      }
      const error = message + (confirmed ? ' Previous rules confirmed.' : ' Browser rule status unconfirmed.')
      await local.set({ enforcementStatus: 'error', enforcementError: error }).catch(() => {})
      await api.action.setBadgeText({ text: '!' }).catch(() => {})
      await api.action.setBadgeBackgroundColor({ color: '#bd4a36' }).catch(() => {})
      return { ok: false, error }
    }
  }

  // Serialize across open popups. Routines are private planning data,
  // independent of policy readbacks, receipts, alarms and undo snapshots.
  async function setRoutine(raw) {
    let library
    try {
      const { focusRoutines } = await local.get({ focusRoutines: null })
      const pack = raw?.action === 'save' ? await loadActivePack(api, loadBundled) : null
      try {
        library = editRoutines(focusRoutines, raw, pack)
      } catch (error) {
        return { ok: false, error: error.message }
      }
      await local.set({ focusRoutines: library })
      return { ok: true, library }
    } catch {
      return { ok: false, error: 'Could not save routines on this device. Try again.' }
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
    reconcile: () => enqueue(() => apply({ clock: true })),
    setPass: raw => enqueue(() => apply({ kind: 'pass', raw })),
    setRoutine: raw => enqueue(() => setRoutine(raw)),
    setSession: (raw, revision) => enqueue(() => apply({ kind: 'session', raw, revision })),
    setSchedule: (raw, revision) => enqueue(() => apply({ kind: 'schedule', raw, revision })),
    undo: revision => enqueue(() => apply({ kind: 'undo', revision })),
    discard: () => enqueue(() => apply({ kind: 'discard' })),
    applySpace: raw => enqueue(() => apply({ kind: 'space', raw })),
    importPolicy: (raw, revision) => enqueue(() => apply({ kind: 'import', raw, revision })),
    refresh,
    start: async () => {
      await api.alarms.create(REFRESH_ALARM, { periodInMinutes: 360, delayInMinutes: 1 }).catch(() => {})
      return enqueue(() => apply({ clock: true }))
    },
  }
}
