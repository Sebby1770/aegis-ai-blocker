import { buildDnrRules, inspectPolicy, RESOURCE_TYPES } from './enforce.js'
import { canonicalHost } from './hostname.js'
import { pilotConnected } from './pilot-store.js'
import { sha256 } from './release.js'
import { readSchedule, scheduledState, scheduleWindow } from './schedule.js'
import { DEFAULT_STATE, normalizeState } from './state.js'

export const PASS_ALARM = 'aegis-access-pass'
const passId = 1_000_000
const minute = 60_000
const lengths = [5, 15, 30]

export function passProblem(host, state, session, pilot) {
  if (pilot) return 'Access passes are unavailable on pilot profiles.'
  if (session) return 'End the focus session before requesting a pass.'
  if (state.paused) return 'Resume your policy to request a pass.'
  if (state.mustBlock.some(name => name === host || host.endsWith('.' + name)))
    return 'A Must stay blocked check protects this site.'
  return ''
}

export function passRule(host) {
  if (!host || canonicalHost(host) !== host) throw new Error('Invalid pass hostname')
  // A requestDomains condition would also allow children. Only allow the
  // exact ASCII authority, any port and path, including an explicit www.
  return {
    id: passId,
    priority: 3,
    action: { type: 'allow' },
    condition: {
      regexFilter: '^https?://' + host.replaceAll('.', '\\.') + '(:[0-9]+)?/',
      resourceTypes: RESOURCE_TYPES,
    },
  }
}

const fields = {
  ...DEFAULT_STATE, receipt: null, appliedState: null, enforcementStatus: '',
  focusSchedule: null, focusSession: null, passEndsAt: null,
}
const refused = error => ({ ok: false, error })
const stale = 'The policy changed. Check the site again before starting a pass.'

// This extension reserves Chromium's session ruleset for one temporary allow.
// Both the rule and its hostname disappear when the browser session ends.
// Never recreate a permission from stored data, including after a crash.
export function managePass(api, { now, loadPack, canonicalRules, paired = pilotConnected }, applyPolicy) {
  const { local, session } = api.storage
  const dnr = api.declarativeNetRequest
  const readPass = async () => (await session.get({ accessPass: null })).accessPass
  const arm = when => api.alarms.create(PASS_ALARM, { when, periodInMinutes: 1 })

  async function revoke() {
    // Always try the reserved ID even if reading the current rules failed.
    const installed = await dnr.getSessionRules().catch(() => [])
    const removeRuleIds = [...new Set([passId, ...installed.map(rule => rule.id)])]
    await dnr.updateSessionRules({ removeRuleIds, addRules: [] })
    if ((await dnr.getSessionRules()).length) throw new Error('Removal unconfirmed')
    await session.remove('accessPass')
    await api.alarms.clear(PASS_ALARM)
  }

  async function check(snapshot, host, minutes, starting) {
    const at = now()
    const { receipt, appliedState, focusSchedule, focusSession } = snapshot
    if (!host || canonicalHost(host) !== host) return refused('Enter a valid hostname.')
    if (!lengths.includes(minutes)) return refused('Choose 5, 15 or 30 minutes.')
    if (!appliedState || !receipt || snapshot.enforcementStatus !== 'applied') return refused(stale)
    const base = normalizeState(snapshot, at)
    const problem = passProblem(host, base, focusSession, await paired())
    if (problem) return refused(problem)
    const pack = await loadPack()
    const plan = readSchedule(focusSchedule, pack)
    const window = scheduleWindow(plan, at)
    const state = window.active ? scheduledState(base, window.current) : base
    if (receipt.packDigest !== await sha256(JSON.stringify(pack)) ||
        (appliedState.nextChange ?? null) !== window.next ||
        JSON.stringify(base) !== JSON.stringify(normalizeState(appliedState.normal ?? appliedState, at)) ||
        state.activePolicyId !== appliedState.activePolicyId) return refused(stale)
    const deadline = starting ? at + minutes * minute : snapshot.passEndsAt
    if (window.next && deadline > window.next)
      return refused('This pass would cross a schedule change. Choose less time or wait for the switch.')
    const inspection = inspectPolicy(pack, state)
    if (inspection.conflicts.length || !inspection.trace(host)?.blocked)
      return refused('Only a currently blocked site with passing checks can use a pass.')
    const rules = buildDnrRules(inspection.resolved)
    const expected = canonicalRules(rules)
    if (canonicalRules(await dnr.getDynamicRules()) !== expected ||
        appliedState.digest !== await sha256(expected)) return refused(stale)
    const digest = await sha256(canonicalRules([...rules, passRule(host)]))
    if (receipt.digest !== (starting ? appliedState.digest : digest)) return refused(stale)
    return { ok: true, digest, at, expected }
  }

  async function grant(snapshot, raw) {
    const { host, minutes, revision } = raw
    if (snapshot.passEndsAt || !revision || snapshot.receipt?.revision !== revision) return refused(stale)
    const review = await check(snapshot, host, minutes, true)
    if (!review.ok) return review
    const endsAt = review.at + minutes * minute
    const accessPass = { host, minutes, startedAt: review.at, endsAt, revision: revision + 1 }
    // Register an expiry *before* weakening enforcement. Never persist this
    // permission among dynamic rules or permanent exceptions.
    await arm(endsAt)
    await session.set({ accessPass })
    const rules = [passRule(host)]
    await dnr.updateSessionRules({ removeRuleIds: [], addRules: rules })
    const [observed, dynamic, latest, pilot] = await Promise.all([
      dnr.getSessionRules(), dnr.getDynamicRules(), local.get(fields), paired(),
    ])
    if (canonicalRules(observed) !== canonicalRules(rules) || canonicalRules(dynamic) !== review.expected ||
        pilot || JSON.stringify(snapshot) !== JSON.stringify(latest) || now() >= endsAt || now() < review.at)
      throw new Error('Pass readback failed')
    const receipt = { ...snapshot.receipt, revision: accessPass.revision, kind: 'pass',
      digest: review.digest, checkedAt: new Date(now()).toISOString() }
    await local.set({ receipt, passEndsAt: endsAt })
    await api.action.setBadgeText({ text: '1×' }).catch(() => {})
    return { ok: true, receipt }
  }

  // Every entry point runs through the controller's existing serial queue.
  return async (options = {}) => {
    const { kind = 'change', raw } = options
    try {
      const [pass, installed] = await Promise.all([readPass(), dnr.getSessionRules()])
      if (!pass && !installed.length) {
        if (kind !== 'pass') return applyPolicy(options)
        if (raw?.action !== 'start') return refused('This pass has already ended.')
        return await grant(await local.get(fields), raw)
      }
      const stored = await local.get(fields)
      const at = now()
      const ending = kind === 'pass' && raw?.action === 'end' && raw.revision === pass?.revision
      const current = pass && !ending && Number.isSafeInteger(pass.startedAt) &&
        pass.startedAt <= at && at < pass.endsAt && pass.endsAt === stored.passEndsAt &&
        pass.endsAt - pass.startedAt === pass.minutes * minute && pass.revision === stored.receipt?.revision &&
        canonicalRules(installed) === canonicalRules([passRule(pass.host)])
      if (current && (await check(stored, pass.host, pass.minutes, false)).ok && now() < pass.endsAt) {
        if (kind !== 'change') return refused('End the current access pass first.')
        await arm(pass.endsAt)
        const receipt = { ...stored.receipt, checkedAt: new Date(now()).toISOString() }
        await local.set({ receipt })
        return { ok: true, receipt }
      }
      await revoke()
      const checked = await applyPolicy({ clock: true })
      return ending || kind === 'change' || !checked.ok ? checked : refused('Pass ended. Review the current policy and try again.')
    } catch {
      // An interrupted grant, failed write or unreadable state must never
      // restore an allow rule. Retry removal even on worker/API errors.
      let message = 'Could not confirm this pass. Temporary access removed. Recheck your policy.'
      try {
        await revoke()
      } catch {
        message = 'Temporary access removal unconfirmed. Retry now or restart this browser.'
        await arm(now() + minute).catch(() => {})
      }
      await local.set({ enforcementStatus: 'error', enforcementError: message }).catch(() => {})
      await api.action.setBadgeText({ text: '!' }).catch(() => {})
      return refused(message)
    }
  }
}
