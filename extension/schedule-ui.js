import { readSchedule, scheduledState, scheduleWindow } from './schedule.js'
import { inspectPolicy } from './enforce.js'

const el = id => document.getElementById('weekly-' + id)
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const when = time => new Date(time).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
const firstPlan = { policyId: 'focus', days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' }
let pack, base, signature, locked, busy = false, blocked = false

const buttons = [1, 2, 3, 4, 5, 6, 0].map(day => {
  const button = document.createElement('button')
  button.type = 'button'
  button.dataset.day = day
  button.title = weekdays[day]
  button.setAttribute('aria-label', weekdays[day])
  button.textContent = weekdays[day].slice(0, 2)
  button.onclick = () => {
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'))
    edit()
  }
  el('days').append(button)
  return button
})

function draft() {
  return readSchedule({
    days: buttons.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => Number(b.dataset.day)),
    start: el('start').value, end: el('end').value, policyId: el('policy').value,
  }, pack)
}

function name(id) {
  return pack.policies.find(policy => policy.id === id)?.name || 'Custom'
}

function warn(message = '') {
  el('warning').hidden = !message
  el('warning').textContent = message
  el('save').disabled = busy || blocked || !!message
}

function edit() {
  el('feedback').textContent = ''
  preview()
}

function preview() {
  el('off').disabled = busy || locked
  el('diff').hidden = true
  el('next').textContent = ''
  el('return').textContent = ''
  try {
    const plan = draft()
    const window = scheduleWindow(plan)
    const normal = inspectPolicy(pack, { ...base, paused: false })
    const during = inspectPolicy(pack, scheduledState(base, plan))
    const savedRules = new Set(normal.resolved.blocked)
    const timedRules = new Set(during.resolved.blocked)
    const added = [...timedRules].filter(host => !savedRules.has(host))
    const removed = [...savedRules].filter(host => !timedRules.has(host))
    const label = name(plan.policyId)
    const regular = name(base.activePolicyId)
    el('clock').textContent = (plan.start > plan.end ? 'Ends the following day · ' : '') +
      'Local time · ' + Intl.DateTimeFormat().resolvedOptions().timeZone
    el('next').textContent = window.active ? label + ' now until ' + when(window.next)
      : label + ' starts ' + when(window.next)
    el('return').textContent = 'Normal policy · ' + regular + '. ' +
      (base.paused ? 'Your pause overrides both policies.' : 'Scheduled rules replace it during these hours.')
    el('diff').hidden = false
    el('changes').textContent = added.length || removed.length
      ? added.length + ' blocks added · ' + removed.length + ' removed' : 'No change to blocked domains'
    el('list').textContent = ['Added domain rules', added.join('\n') || 'None', '',
      'Removed domain rules', removed.join('\n') || 'None', '',
      'A parent rule can still cover a removed subdomain.'].join('\n')
    const conflict = normal.conflicts[0] || during.conflicts[0]
    if (conflict) return warn((normal.conflicts.length ? 'Normal policy' : label) + ' · ' +
      conflict.host + (conflict.key === 'mustWork' ? ' must keep working.' : ' must stay blocked.'))
    warn()
  } catch (error) {
    warn(error.message)
  }
}

async function save(raw) {
  if (busy || locked) return
  busy = true
  el('save').disabled = el('off').disabled = true
  el('feedback').textContent = 'Checking browser rules…'
  try {
    const result = await chrome.runtime.sendMessage({ type: 'aegis:schedule', raw })
    el('feedback').textContent = result?.ok
      ? (raw ? 'Schedule saved. Browser rules checked.' : 'Schedule off. Normal settings restored.')
      : result?.error || 'Schedule not saved. Try again.'
  } catch {
    el('feedback').textContent = 'Could not reach the browser. Reopen the popup and check the schedule.'
  } finally {
    busy = false
    preview()
  }
}

el('editor').addEventListener('input', edit)
el('editor').onsubmit = event => {
  event.preventDefault()
  preview()
  if (!el('save').disabled) void save(draft())
}
el('off').onclick = () => void save(null)

export function renderSchedule(activePack, selection, stored, pending, failed) {
  pack = activePack
  base = selection
  const saved = stored.focusSchedule
  let plan
  try { plan = readSchedule(saved, pack) } catch { plan = null }
  const normal = name(base.activePolicyId)
  const window = scheduleWindow(plan)
  const invalid = !!saved && !plan
  const stale = !!plan && stored.appliedState?.nextChange !== window.next
  const live = window.active && !base.paused
  const hasPass = !!stored.accessPass || !!stored.passEndsAt
  locked = !!stored.focusSession || hasPass
  el('locked').textContent = hasPass ? 'End the access pass before editing the schedule.'
    : 'End the focus session before editing the schedule.'
  el('locked').hidden = !locked
  blocked = locked || (pending && !failed)
  el('badge').textContent = invalid || (plan && failed) ? 'Check' : !plan ? 'Off' : base.paused ? 'Paused'
    : pending || stale ? 'Checking' : live ? 'Active' : 'On'
  el('summary').textContent = invalid ? 'Unavailable preset or invalid times. Review settings.'
    : !plan ? 'Switch presets automatically'
    : failed ? 'Schedule unconfirmed. Review the error above.'
    : pending || stale ? 'Waiting for a fresh browser check'
    : base.paused ? 'Manual pause takes priority'
    : live ? name(plan.policyId) + ' until ' + when(window.next)
    : name(plan.policyId) + ' starts ' + when(window.next)
  el('save').textContent = saved ? 'Save schedule' : 'Turn on schedule'
  el('off').hidden = !saved
  document.getElementById('weekly').dataset.live = String(live && !failed && !pending && !stale)
  document.getElementById('policy-hint').textContent = saved ? 'Outside scheduled hours · ' + normal : 'Applies to this browser'
  document.getElementById('schedule-import').hidden = !saved
  document.getElementById('policy-file').disabled = !!saved || locked
  const next = JSON.stringify([pack.version, saved])
  if (signature !== next) {
    signature = next
    const value = plan || firstPlan
    el('policy').replaceChildren(...pack.policies.map(policy => new Option(policy.name, policy.id)))
    el('policy').value = value.policyId
    el('start').value = value.start
    el('end').value = value.end
    for (const b of buttons) b.setAttribute('aria-pressed', String(value.days.includes(Number(b.dataset.day))))
  }
  preview()
}
