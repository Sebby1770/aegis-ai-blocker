// One explicit approval covers both the normal policy and all scheduled hours.
// The popup and worker independently decode the same file. No file name or
// arbitrary document metadata needs to live in browser storage.
import { sha256 } from './release.js'
import { readSchedule, scheduleWindow } from './schedule.js'
import { readSpaceFile } from './space-file.js'
import { importPolicy, normalizeState } from './state.js'
import { validateWeek, weekDocument } from './week-file.js'

export function writeBrowserSpace(name, pack, base, plan, now = Date.now()) {
  const preset = pack.policies.find(policy => policy.id === base.activePolicyId)
  if (!preset && base.activePolicyId !== 'custom') throw Error('Choose an available preset before saving.')
  const categories = new Set(pack.services.map(service => service.category))
  const enabledCategories = Object.fromEntries([...categories].map(id => [
    id, preset ? preset.block.includes(id) : base.enabledCategories[id] !== false,
  ]))
  const settings = {
    activePolicyId: base.activePolicyId, enabledCategories,
    strictMode: preset ? preset.strict : base.strictMode, exportFormat: 'adguard',
    allowDomains: base.allowDomains, blockDomains: base.blockDomains,
    mustWork: base.mustWork, mustBlock: base.mustBlock,
  }
  const policy = {
    kind: 'aegis-policy', version: 1, createdAt: new Date(now).toISOString(),
    rulePackVersion: pack.version, settings,
  }
  const doc = { kind: 'aegis-space', version: 1, name: name.trim(), policy,
    week: plan ? weekDocument(plan, pack) : null }
  // A complete document can exceed the size limit even when its lists fit.
  const raw = JSON.stringify(doc)
  readSpaceFile(raw, pack)
  return raw
}

export const staleReview = 'The policy, hours or active window changed. Open the space again to review it.'

// A revision alone cannot detect an in-flight edit to settings or a clock
// transition that changes the result of the proposed (still inactive) week.
export async function prepareSpace(raw, pack, stored, at = Date.now()) {
  const { receipt, appliedState } = stored
  if (stored.passEndsAt || stored.accessPass) throw Error('End your access pass first.')
  if (stored.focusSession) throw Error('End your focus session first.')
  if (stored.enforcementStatus !== 'applied' || !receipt || !appliedState ||
      receipt.packDigest !== await sha256(JSON.stringify(pack)) ||
      receipt.digest !== appliedState.digest) throw Error('Check your browser rules before opening a space.')
  const prior = normalizeState(stored, at)
  const priorPlan = readSchedule(stored.focusSchedule ?? null, pack)
  const confirmed = appliedState.normal ?? appliedState
  const priorSlot = scheduleWindow(priorPlan, at)
  if (JSON.stringify(prior) !== JSON.stringify(normalizeState(confirmed, at)) ||
      prior.paused !== confirmed.paused || (appliedState.nextChange ?? null) !== priorSlot.next)
    throw Error(staleReview)
  const doc = readSpaceFile(raw, pack)
  const base = importPolicy(JSON.stringify(doc.policy), pack, prior)
  const plan = doc.week ? validateWeek(doc.week, pack) : null
  const slot = scheduleWindow(plan, at)
  const key = await sha256(JSON.stringify([
    raw, receipt.revision, receipt.digest, receipt.packDigest, prior, priorPlan, priorSlot.next,
    stored.weeklyTemplate ?? null, slot.next,
  ]))
  return { name: doc.name, prior, priorPlan, priorSlot, base, plan, slot, key }
}
