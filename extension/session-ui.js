import { scheduleWindow } from './schedule.js'
import { inspectPolicy } from './enforce.js'
import { canExtend, sessionHosts, updateSession } from './session.js'

const el = id => document.getElementById('session-' + id)
const editor = el('editor')
const clock = time => new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
let pack, state, base, plan, active, saved, timer, pending, failed, signature
let busy = false

function draft() {
  return {
    action: 'start',
    policyId: el('policy').value || null,
    domains: sessionHosts(el('sites').value),
    minutes: Number(new FormData(editor).get('minutes')),
  }
}

function updateClock() {
  const seconds = Math.max(0, Math.ceil((active.endsAt - Date.now()) / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, '0')
  el('timer').textContent = (hours ? hours + ':' : '') + minutes + ':' + String(seconds % 60).padStart(2, '0')
  el('progress').value = 1 - (seconds * 1000) / (active.endsAt - active.startedAt)
  if (seconds) return
  clearInterval(timer)
  el('summary').textContent = 'Session over · checking your regular rules…'
  el('extend').disabled = true
  void chrome.runtime.sendMessage({ type: 'aegis:reconcile' }).catch(() => {
    el('summary').textContent = 'Reopen the popup to check your rules.'
  })
}

function preview() {
  const running = !!saved
  editor.hidden = running
  el('start').hidden = running
  el('start').disabled = true
  el('end').hidden = !running
  el('end').disabled = busy || (pending && !failed)
  el('extend').hidden = !active
  el('extend').disabled = busy || pending || failed || !active || !canExtend(active)
  el('diff').hidden = true
  el('list').textContent = ''
  el('warning').hidden = true
  el('warning').textContent = ''
  el('note').textContent = ''
  try {
    if (running && !active) {
      el('note').textContent = 'Check your rules or end the session to restore your regular settings.'
      return
    }
    if (state.paused) throw new Error('Resume protection before starting a session.')
    const choice = active || updateSession(draft(), null, pack, Date.now())
    const normal = new Set(inspectPolicy(pack, state).resolved.blocked)
    const focused = inspectPolicy(pack, state, choice)
    const covered = choice.domains.find(host => !focused.trace(host).blocked)
    if (covered) throw new Error(covered + ' is already allowed. Check your exceptions.')
    const added = focused.resolved.blocked.filter(host => !normal.has(host))
    el('diff').hidden = false
    el('changes').textContent = added.length
      ? added.length + ' extra block ' + (added.length === 1 ? 'rule' : 'rules') + ' · none removed'
      : 'Your existing rules already cover this selection'
    el('list').textContent = [
      'Additional rules right now', added.join('\n') || 'None',
      ...(choice.domains.length ? ['', 'Session sites', choice.domains.join('\n')] : []),
    ].join('\n')
    const conflict = focused.conflicts[0]
    if (conflict) throw new Error(conflict.host + (conflict.key === 'mustWork' ? ' must keep working.' : ' must stay blocked.'))
    const expected = plan && scheduleWindow(plan, choice.endsAt).active ? plan.policyId : base.activePolicyId
    const nextName = pack.policies.find(policy => policy.id === expected)?.name || 'Custom'
    el('note').textContent = (active && !canExtend(active) ? 'Four hour limit. ' : '') +
      (active ? 'Afterwards · ' + nextName + '. ' : '') +
      'Weekly schedules keep running. End the session before pausing.'
    if (failed) throw new Error('Resolve the pending changes above to continue.')
    el('start').disabled = busy || pending
  } catch (error) {
    el('warning').hidden = false
    el('warning').textContent = error.message
  }
}

async function commit(raw) {
  if (busy) return
  busy = true
  preview()
  el('feedback').textContent = 'Checking installed rules…'
  try {
    const result = await chrome.runtime.sendMessage({ type: 'aegis:session', raw })
    el('feedback').textContent = result?.ok
      ? (raw.action === 'end' ? 'Session ended. Regular rules checked.' : 'Session saved. Browser rules checked.')
      : result?.error || 'Could not save the session. Please retry.'
  } catch {
    el('feedback').textContent = 'Reopen the extension and check the current session.'
  } finally {
    busy = false
    preview()
  }
}

editor.oninput = () => {
  el('feedback').textContent = ''
  preview()
}
editor.onsubmit = event => {
  event.preventDefault()
  preview()
  if (!el('start').disabled && !saved) void commit(draft())
}
el('extend').onclick = () => void commit({ action: 'extend', endsAt: active.endsAt })
el('end').onclick = () => void commit({ action: 'end', endsAt: saved.endsAt })

export function renderSession({ activePack, selection, normal, schedule, stored, session, checking, error }) {
  pack = activePack
  state = selection
  base = normal
  plan = schedule
  if (!busy && saved && !stored.focusSession) {
    el('feedback').textContent = failed || error || checking ? '' : 'Session ended. Regular rules checked.'
  }
  saved = stored.focusSession
  active = session
  pending = checking
  failed = error
  const panel = document.getElementById('session')
  panel.dataset.live = String(!!active && !failed && !pending)
  if (signature !== pack.version) {
    signature = pack.version
    el('policy').replaceChildren(...pack.policies.map(policy => new Option(policy.name, policy.id)),
      new Option('Only my extra sites', ''))
    el('policy').value = 'strict-no-ai'
  }
  el('timer').hidden = el('progress').hidden = !active
  clearInterval(timer)
  if (active) {
    el('sites').value = ''
    const name = pack.policies.find(policy => policy.id === active.policyId)?.name || 'Extra sites'
    el('summary').textContent = failed ? 'Check session rules' : pending
      ? 'Checking session rules…' : name + ' · ends at ' + clock(active.endsAt)
    timer = setInterval(updateClock, 1000)
    updateClock()
  } else {
    el('summary').textContent = saved ? 'Review session status' : 'Add temporary blocks for 25, 50 or 90 minutes'
  }
  preview()
}
