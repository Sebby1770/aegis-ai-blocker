import { renderFinder } from './time-ui.js'
import { renderSpaces } from './spaces-ui.js'
import { previewPass, renderPass } from './pass-ui.js'
import { pilotConnected } from './pilot-store.js'
import { canonicalHost } from './hostname.js'
import { RELEASE_KEYS } from './config.js'
import { readSchedule, scheduledState, scheduleWindow } from './schedule.js'
import { readSession } from './session.js'
import { renderSession } from './session-ui.js'
import { renderSchedule, traceWeek, weekConflict } from './schedule-ui.js'
import { inspectPolicy } from './enforce.js'
import { loadActivePack } from './controller.js'
import { toValidDomain } from './pack-validate.js'
import { DEFAULT_STATE, MAX_EXCEPTIONS, normalizeState, importPolicy } from './state.js'

const byId = (id) => document.getElementById(id)
const modesEl = byId('modes')
const statusEl = byId('status')
const countEl = byId('count')
const pauseEl = byId('pause')
const durationEl = byId('pause-duration')
const packEl = byId('pack')
const refreshEl = byId('refresh')
let renderRevision = 0
let scheduleWakeup
let modeSignature = ''
const chipSignatures = {}
let writeQueue = Promise.resolve()

function notice(message) {
  byId('notice').textContent = message
  byId('notice').hidden = !message
}

// Serialize every read-modify-write in this popup, including different forms
// and chip removals. A second edit cannot overwrite a still-pending first edit.
function mutate(operation) {
  const result = writeQueue.then(operation)
  writeQueue = result.catch(() => notice('Could not save your changes. Please try again.'))
  return result
}

byId('site-jump').onclick = () => {
  byId('review-heading').scrollIntoView({ block: 'start' })
  byId('site').focus({ preventScroll: true })
}
for (const [button, panel] of [['week-jump', 'weekly'], ['proof-jump', 'proof']]) {
  byId(button).onclick = () => {
    const section = byId(panel)
    section.open = true
    section.scrollIntoView({ block: 'start' })
    section.querySelector('summary').focus({ preventScroll: true })
  }
}
byId('policy-jump').onclick = () => {
  byId('modes-heading').scrollIntoView({ block: 'start' })
  const current = modesEl.querySelector('[aria-pressed=true]') ?? modesEl.firstElementChild
  current?.focus({ preventScroll: true })
}
byId('policy-top').onclick = () => {
  window.scrollTo(0, 0)
  byId('protection').focus({ preventScroll: true })
}

function renderModes(pack, state) {
  const signature = JSON.stringify([pack.policies, state.activePolicyId])
  if (modeSignature === signature) return
  modeSignature = signature
  const focusedPolicy = modesEl.contains(document.activeElement) ? document.activeElement.dataset.policyId : null
  modesEl.replaceChildren()
  for (const policy of pack.policies) {
    const selected = policy.id === state.activePolicyId
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `mode ${selected ? 'selected' : ''}`
    button.dataset.policyId = policy.id
    button.setAttribute('aria-pressed', String(selected))
    const name = document.createElement('strong')
    name.textContent = policy.name
    const tagline = document.createElement('small')
    tagline.textContent = policy.tagline
    const tick = document.createElement('span')
    tick.className = 'mode-check'
    tick.setAttribute('aria-hidden', 'true')
    tick.textContent = selected ? '✓' : ''
    button.append(name, tagline, tick)
    button.addEventListener('click', () => {
      void mutate(() => chrome.storage.local.set({ activePolicyId: policy.id, paused: false, resumeAt: null })).catch(() => {})
    })
    modesEl.append(button)
    if (policy.id === focusedPolicy) button.focus()
  }
}

function renderChips(listEl, domains, storageKey) {
  const signature = JSON.stringify(domains)
  if (chipSignatures[storageKey] === signature) return
  chipSignatures[storageKey] = signature
  listEl.replaceChildren()
  if (domains.length === 0) {
    const empty = document.createElement('span')
    empty.className = 'chips-empty'
    empty.textContent = 'No exceptions added.'
    listEl.append(empty)
    return
  }
  for (const domain of domains) {
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.className = 'chip'
    chip.title = `Remove ${domain}`
    chip.setAttribute('aria-label', `Remove ${domain}`)
    chip.textContent = `${domain} ×`
    chip.addEventListener('click', () => {
      chip.disabled = true
      void mutate(async () => {
        const state = normalizeState(await chrome.storage.local.get(DEFAULT_STATE))
        await chrome.storage.local.set({ [storageKey]: state[storageKey].filter((entry) => entry !== domain) })
      }).catch(() => { chip.disabled = false })
    })
    listEl.append(chip)
  }
}

function wireExceptionForm(kind) {
  const form = byId(`${kind}-form`)
  const input = byId(`${kind}-input`)
  const storageKey = `${kind}Domains`
  const otherKey = kind === 'allow' ? 'blockDomains' : 'allowDomains'
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const domain = toValidDomain(input.value)
    if (!domain) {
      input.setCustomValidity('Enter a domain like example.com')
      input.reportValidity()
      return
    }
    input.setCustomValidity('')
    input.disabled = true
    form.querySelector('button').disabled = true
    try {
      const added = await mutate(async () => {
        const state = normalizeState(await chrome.storage.local.get(DEFAULT_STATE))
        const list = state[storageKey]
        if (list.includes(domain)) { notice('That domain is already in this list.'); return false }
        if (list.length >= MAX_EXCEPTIONS) { notice(`You can save up to ${MAX_EXCEPTIONS} exceptions per list.`); return false }
        if (kind === 'block' && state.allowDomains.some(parent => domain === parent || domain.endsWith('.' + parent))) {
          notice('This domain is always allowed. Remove its allow exception before blocking it.')
          return false
        }
        await chrome.storage.local.set({
          [storageKey]: [...list, domain],
          [otherKey]: state[otherKey].filter((entry) => entry !== domain),
        })
        notice('')
        return true
      })
      if (added) { input.value = ''; showScope() }
    } catch {
      // mutate displays a recoverable error; preserve the user's input.
    } finally {
      input.disabled = false
      form.querySelector('button').disabled = false
      input.focus()
    }
  })
  const showScope = () => {
    input.setCustomValidity('')
    const host = toValidDomain(input.value)
    byId(kind + '-scope').textContent = host
      ? (kind === 'allow' ? 'Allow ' : 'Block ') + host + ' and all its subdomains in this browser.'
      : ''
  }
  input.addEventListener('input', showScope)

}

async function render() {
  const revision = ++renderRevision
  try {
    const [pack, stored, { accessPass }, pilot] = await Promise.all([
      loadActivePack(chrome),
      chrome.storage.local.get({ ...DEFAULT_STATE, enforcementStatus: '', enforcementError: '', appliedState: null, blockedCount: 0, packVersion: '', packCheckedAt: '', refreshStatus: '', previousState: null, receipt: null, focusSchedule: null, weeklyTemplate: null, focusSession: null, focusRoutines: null, passEndsAt: null }),
      chrome.storage.session.get({ accessPass: null }),
      pilotConnected().catch(() => true),
    ])
    if (revision !== renderRevision) return
    stored.accessPass = accessPass
    const base = normalizeState(stored)
    let plan
    try { plan = readSchedule(stored.focusSchedule, pack) } catch { plan = null }
    let session, invalidSession = false
    try { session = readSession(stored.focusSession, pack) } catch { invalidSession = true }
    const slot = scheduleWindow(plan)
    const state = slot.active && !base.paused ? scheduledState(base, slot.current) : base
    clearTimeout(scheduleWakeup)
    if (slot.next) scheduleWakeup = setTimeout(() => {
      void chrome.runtime.sendMessage({ type: 'aegis:reconcile' }).catch(() => notice('Reopen to recheck your schedule.'))
      void render()
    }, Math.max(250, slot.next - Date.now() + 50))
    renderModes(pack, base)
    const hasPass = !!accessPass || !!stored.passEndsAt
    for (const button of modesEl.children) button.disabled = !!stored.focusSession || hasPass
    byId('policy-jump').hidden = !!stored.focusSession || hasPass
    byId('session').hidden = hasPass
    byId('pass-import').hidden = !hasPass
    byId('session-import').hidden = !stored.focusSession
    pauseEl.closest('.pause-controls').hidden = !!stored.focusSession || hasPass
    renderChips(byId('allow-list'), state.allowDomains, 'allowDomains')
    renderChips(byId('block-list'), state.blockDomains, 'blockDomains')
    byId('exception-count').textContent = String(state.allowDomains.length + state.blockDomains.length)
    const applied = stored.appliedState
    byId('profile').textContent = applied ? (pack.policies.find(policy => policy.id === applied.activePolicyId)?.name ?? 'Custom') + (applied.sessionEndsAt ? ' + session' : stored.passEndsAt ? ' + pass' : '') + ' · last confirmed policy' : ''
    const pending = stored.enforcementStatus === 'applying' || !applied ||
      (accessPass?.endsAt ?? null) !== stored.passEndsAt || accessPass?.endsAt <= Date.now() ||
      session?.endsAt !== applied.sessionEndsAt ||
      (plan && applied.nextChange !== slot.next) ||
      Object.keys(DEFAULT_STATE).some((key) => JSON.stringify(state[key]) !== JSON.stringify(applied[key]) ||
        JSON.stringify(base[key]) !== JSON.stringify((applied.normal ?? applied)[key]))
    const failed = invalidSession || stored.enforcementStatus === 'error' || (!!stored.focusSchedule && !plan)
    renderSchedule(pack, base, stored, pending, failed)
    renderSpaces({ pack, base, plan, stored, pending, failed })
    renderFinder({ pack, base, plan, stored, pending, failed, pilot, refresh: render })
    if (stored.focusSession) byId('policy-hint').textContent = 'End your session before switching'
    renderSession({ activePack: pack, selection: state, normal: base, schedule: plan, stored, session,
      checking: pending, error: failed })
    renderReview(pack, state, stored, session, pending, failed)
    renderPass({ state, stored, pilot, checking: pending, failed, next: slot.next })
    if (hasPass) byId('policy-hint').textContent = 'End your pass before switching'
    byId('checks').inert = byId('requirements').inert = hasPass
    byId('allow-form').closest('details').inert = hasPass
    const paused = Boolean(applied?.paused)
    byId('protection').dataset.state = failed ? 'error' : pending ? 'pending' : paused ? 'paused' : 'active'
    statusEl.textContent = failed ? 'Changes not applied' : pending ? 'Applying your settings…' : paused ? 'Policy paused' : 'Browser protection active'
    countEl.textContent = failed ? 'Check browser rules' : applied ? `${stored.blockedCount} domain rules applied` : 'Waiting for confirmation'
    const resumes = paused && applied.resumeAt ? ` Resumes at ${new Date(applied.resumeAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : ''
    byId('status-detail').textContent = failed ? 'Review the proposed settings below before retrying or discarding them.' : paused
      ? `${stored.blockedCount > 0 ? 'Your custom blocks remain active.' : 'No domains are currently blocked by Aegis.'}${resumes || ' Resume whenever you are ready.'}`
      : 'Rules apply to new requests in this browser. Reload an already-open page after changing policies.'
    pauseEl.textContent = state.paused ? 'Resume now' : 'Pause policy'
    durationEl.hidden = state.paused
    byId('error').hidden = !failed
    byId('error-message').textContent = stored.enforcementError || (invalidSession ? 'End the invalid focus session and check your system clock.' : failed ? 'Review the weekly schedule or turn it off.' : '')
    packEl.textContent = `Rule pack ${stored.packVersion || pack.version}`
    if (!Object.keys(RELEASE_KEYS).length) {
      refreshEl.hidden = true
      byId('freshness').textContent = 'Bundled rules · updates with the extension'
      return
    }
    const checked = Date.parse(stored.packCheckedAt)
    byId('freshness').textContent = stored.refreshStatus === 'error'
      ? 'Update check failed. Current pack retained.'
      : stored.refreshStatus === 'checking'
        ? 'Checking for updates…'
        : Number.isFinite(checked) ? `Checked ${new Date(checked).toLocaleDateString()}` : 'Bundled rules · checks every 6 hours'
  } catch {
    renderSpaces(null)
    renderFinder(null)
    statusEl.textContent = 'Protection status unavailable'
    byId('protection').dataset.state = 'error'
    notice('Could not read your browser settings. Reopen the popup to try again.')
  }
}

pauseEl.addEventListener('click', () => {
  pauseEl.disabled = true
  const minutes = Number(durationEl.value)
  void mutate(async () => {
    const state = normalizeState(await chrome.storage.local.get(DEFAULT_STATE))
    await chrome.storage.local.set({ paused: !state.paused, resumeAt: state.paused || minutes === 0 ? null : Date.now() + minutes * 60000 })
  }).catch(() => {}).finally(() => { pauseEl.disabled = false })
})

async function request(type, button, raw, revision) {
  button.disabled = true
  try {
    const result = await chrome.runtime.sendMessage({ type, raw, revision })
    if (!result?.ok) notice(result?.error || 'The request did not complete. Please try again.')
    else notice(type === 'aegis:refresh' ? 'Update check complete.' : ['aegis:retry', 'aegis:reconcile'].includes(type) ? '' : 'Browser rules checked successfully.')
    return result?.ok
  } catch {
    notice('The background worker is unavailable. Reload the extension and try again.')
  } finally {
    button.disabled = false
    await render()
  }
}

refreshEl.addEventListener('click', () => { void request('aegis:refresh', refreshEl) })
byId('retry').addEventListener('click', () => { void request('aegis:retry', byId('retry')) })
wireExceptionForm('allow')
wireExceptionForm('block')
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'local' || area === 'session') void render()
})
void render()
// Reconcile a stale/expired pause on popup open as well as alarms and startup.
void request('aegis:reconcile', pauseEl)

const site = byId('site')
let inspection, activePass, reviewSignature = '', previewRaw = '', lastReceipt
function explain(result) {
  if (!result) return 'Enter a valid hostname or HTTP(S) URL.'
  const prefix = result.host + (result.blocked ? ' would be blocked' : ' has no Aegis browser block')
  return prefix + (result.match ? ' · ' + result.source + (result.inherited ? ' via parent ' : ' on ') + result.match : '') + '.'
}
function traceInput() {
  const result = inspection?.trace(site.value)
  const permitted = result && activePass?.host === result.host && activePass.endsAt > Date.now()
  byId('trace').textContent = permitted
    ? result.host + ' has a temporary HTTP and HTTPS pass. Its usual block returns when the pass ends.'
    : site.value
    ? explain(result)
    : activePass ? 'Check a hostname against your policy and active pass.'
      : 'Enter a site to check the selected rules. Checks stay on this device.'
  byId('trace').dataset.blocked = String(!permitted && !!result?.blocked)
  byId('time-site').hidden = !result || !!activePass
  traceWeek(result?.host)
  previewPass(result)
  byId('checks').hidden = !result || !!activePass
  byId('review-exception').hidden = !!activePass || !result?.blocked || !toValidDomain(result.host)
}
function inspectHost(host) {
  site.value = host
  traceInput()
  site.focus()
}
function button(text, action) {
  const node = document.createElement('button')
  node.type = 'button'
  node.textContent = text
  node.addEventListener('click', action)
  return node
}
function setRequirement(key, host, remove = false) {
  if (!host) return
  void mutate(async () => {
    const state = normalizeState(await chrome.storage.local.get(DEFAULT_STATE))
    const list = state[key].filter(entry => entry !== host)
    if (!remove && list.length >= MAX_EXCEPTIONS) return notice('Remove a requirement before adding another.')
    if (!remove && state[key === 'mustBlock' ? 'mustWork' : 'mustBlock'].includes(host)) {
      return notice('Remove the opposite requirement before changing it.')
    }
    if (!remove) list.push(host)
    await chrome.storage.local.set({ [key]: list })
    notice('')
  }).catch(() => {})
}
function renderReview(pack, state, stored, session, pending, failed) {
  lastReceipt = stored.receipt
  byId('receipt').textContent = lastReceipt ? JSON.stringify(lastReceipt, null, 2) : 'No successful readback yet.'
  byId('save-proof').disabled = !lastReceipt
  byId('verification').textContent = failed ? 'Proposed changes pending'
    : pending || !lastReceipt ? 'Checking browser rules…'
      : 'Revision ' + lastReceipt.revision + ' · ' + new Date(lastReceipt.checkedAt).toLocaleTimeString()
  byId('undo').hidden = !stored.previousState || !!stored.focusSchedule || !!stored.focusSession || !!stored.accessPass || !!stored.passEndsAt || pending || failed
  byId('discard').hidden = !failed || !stored.appliedState
  activePass = failed || pending ? null : stored.accessPass
  const signature = JSON.stringify([pack.version, lastReceipt?.revision, state, stored.focusSchedule, session, activePass, stored.passEndsAt])
  if (signature === reviewSignature) return
  reviewSignature = signature
  if (previewRaw) clearPreview()
  inspection = inspectPolicy(pack, state, session)
  traceInput()
  const required = byId('requirements')
  required.replaceChildren()
  for (const key of ['mustWork', 'mustBlock']) {
    for (const host of state[key]) {
      const period = weekConflict(host, key)
      const conflict = !!period || inspection.conflicts.some(c => c.host === host && c.key === key)
      const row = document.createElement('div')
      row.className = 'requirement'
      row.dataset.conflict = String(conflict)
      const label = document.createElement('span')
      label.textContent = (conflict ? 'Conflict · ' : 'Matches · ') +
        (key === 'mustWork' ? 'Keep working' : 'Keep blocked') + ' · ' +
        (period ? host + ' fails in ' + period + '.' : explain(inspection.trace(host)))
      const remove = button('Remove', () => setRequirement(key, host, true))
      remove.setAttribute('aria-label', 'Remove requirement for ' + host)
      row.append(label, remove)
      required.append(row)
    }
  }
  const inherited = pack.services.flatMap(s => s.domains).filter(host => {
    const result = inspection.trace(host)
    return result?.blocked && result.inherited && !inspection.resolved.blocked.includes(host)
  })
  byId('inherited-review').hidden = !inherited.length
  byId('inherited-count').textContent = inherited.length + ' sites covered by parent blocks'
  byId('inherited').replaceChildren(...inherited.map(host => {
    const chip = button(host, () => inspectHost(host))
    chip.className = 'chip'
    return chip
  }))
}
byId('review-exception').onclick = () => {
  const input = byId('allow-input')
  input.closest('details').open = true
  input.value = canonicalHost(site.value) ?? ''
  input.dispatchEvent(new Event('input'))
  input.focus()
}
site.addEventListener('input', traceInput)
byId('example').onclick = () => inspectHost('api.openai.com')
byId('require-work').onclick = () => setRequirement('mustWork', canonicalHost(site.value))
byId('require-block').onclick = () => setRequirement('mustBlock', canonicalHost(site.value))
byId('undo').onclick = () => request('aegis:undo', byId('undo'), null, lastReceipt?.revision)
byId('discard').onclick = () => request('aegis:discard', byId('discard'))
byId('save-proof').onclick = () => {
  if (!lastReceipt) return
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([JSON.stringify(lastReceipt, null, 2)], { type: 'application/json' }))
  link.href = url
  link.download = 'aegis-readback-' + lastReceipt.revision + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function clearPreview() {
  previewRaw = ''
  byId('preview').hidden = true
  byId('apply-import').hidden = true
  byId('policy-file').value = ''
}
byId('policy-file').onchange = async event => {
  const file = event.target.files[0]
  clearPreview()
  if (!file) return
  try {
    if (file.size > 262144) throw new Error('This policy exceeds 256 KiB.')
    const reviewed = reviewSignature
    const [raw, pack, local] = await Promise.all([file.text(), loadActivePack(chrome), chrome.storage.local.get(DEFAULT_STATE)])
    if (byId('policy-file').disabled || reviewed !== reviewSignature) return
    const state = importPolicy(raw, pack, local)
    const { resolved, conflicts } = inspectPolicy(pack, state)
    const prior = inspectPolicy(pack, normalizeState(local)).resolved
    const diff = (before, after) => ({
      added: after.filter(value => !before.includes(value)), removed: before.filter(value => !after.includes(value)),
    })
    byId('preview').hidden = false
    byId('preview').textContent = [
      'Replaces the current selection and resumes the policy. All allow and block rules cover descendants.',
      ...conflicts.map(c => 'Conflict · ' + explain(c)),
      JSON.stringify({ policy: state.activePolicyId, block: diff(prior.blocked, resolved.blocked),
        allow: diff(prior.allowed, resolved.allowed), mustWork: state.mustWork, mustBlock: state.mustBlock }, null, 2),
    ].join('\n')
    if (!conflicts.length) {
      previewRaw = raw
      byId('apply-import').hidden = false
    }
  } catch (error) {
    notice(error instanceof SyntaxError ? 'Choose a valid JSON policy file.' : error.message)
  }
}
byId('apply-import').onclick = async () => {
  if (previewRaw && await request('aegis:import', byId('apply-import'), previewRaw, lastReceipt?.revision)) clearPreview()
}
