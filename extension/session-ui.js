import { connectRoutines } from './routine-ui.js'
import { scheduleWindow } from './schedule.js'
import { inspectPolicy } from './enforce.js'
import { canExtend, sessionHosts, updateSession } from './session.js'

const el = id => document.getElementById('session-' + id)
const editor = el('editor')
const clock = time => new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
let pack, state, base, plan, active, saved, timer, pending, failed, signature
let busy = false, revision
const routines = connectRoutines({
  draft,
  refresh: preview,
  load(entry) {
    editor.reset()
    el('policy').value = entry ? entry.policyId ?? '' : 'strict-no-ai'
    editor.elements.namedItem('minutes').value = String(entry?.minutes ?? 25)
    el('sites').value = entry?.domains.join('\n') ?? ''
    el('feedback').textContent = ''
    el('diff').open = false
  },
})

function draft() {
  if (el('policy').selectedIndex < 0) throw new Error('This preset is unavailable. Select a replacement.')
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
  el('timer').dataset.hours = String(!!hours)
  const elapsed = Math.max(0, 1 - (seconds * 1000) / (active.endsAt - active.startedAt))
  el('progress').value = elapsed
  el('ring').setAttribute('stroke-dashoffset', String(elapsed))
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
  editor.inert = busy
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
  let valid = false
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
    const expected = scheduleWindow(plan, choice.endsAt).current?.policyId ?? base.activePolicyId
    const nextName = pack.policies.find(policy => policy.id === expected)?.name || 'Custom'
    el('note').textContent = (active && !canExtend(active) ? 'Four hour limit. ' : '') +
      'Afterwards · ' + nextName + '. ' +
      (plan ? 'Weekly switches continue during focus.' : 'End the session before pausing.')
    if (failed) throw new Error('Resolve the pending changes above to continue.')
    valid = true
  } catch (error) {
    el('warning').hidden = false
    el('warning').textContent = error.message
  } finally {
    const locked = routines.render({ running, busy, valid })
    el('start').disabled = running || !valid || locked || pending || !revision
    el('buttons').hidden = !running && !document.getElementById('routine-editor').hidden
  }
}

async function commit(raw) {
  if (busy) return
  busy = true
  preview()
  el('feedback').textContent = 'Checking installed rules…'
  try {
    const result = await chrome.runtime.sendMessage({ type: 'aegis:session', raw,
      revision: raw.action === 'start' ? revision : undefined })
    el('feedback').textContent = result?.ok
      ? (raw.action === 'end' ? 'Session ended. Regular rules checked.' : 'Session saved. Browser rules checked.')
      : result?.error || 'Could not save the session. Please retry.'
    if (result?.ok) {
      const heading = document.querySelector('#session > summary')
      heading.scrollIntoView({ block: 'nearest' })
      heading.focus({ preventScroll: true })
    } else el('feedback').scrollIntoView({ block: 'nearest' })
  } catch {
    el('feedback').textContent = 'Reopen the extension and check the current session.'
  } finally {
    busy = false
    preview()
  }
}

editor.oninput = () => {
  routines.clearFeedback()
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
  revision = stored.receipt?.revision
  routines.read(stored.focusRoutines, pack)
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
  panel.dataset.running = String(!!active)
  el('dial').hidden = el('duration').hidden = el('progress').hidden = !active
  el('symbol').toggleAttribute('hidden', !!active)
  clearInterval(timer)
  if (active) {
    el('sites').value = ''
    el('duration').textContent = Math.round((active.endsAt - active.startedAt) / 60000) + ' min' +
      (active.domains.length ? ' · ' + active.domains.length + (active.domains.length === 1 ? ' extra site' : ' extra sites') : '')
    const name = pack.policies.find(policy => policy.id === active.policyId)?.name || 'Extra sites'
    el('summary').textContent = failed ? 'Check session rules' : pending
      ? 'Checking session rules…' : name + ' · ends at ' + clock(active.endsAt)
    timer = setInterval(updateClock, 1000)
    updateClock()
  } else {
    el('summary').textContent = saved ? 'Review session status' : 'Add temporary blocks or reuse a routine'
  }
  preview()
}
