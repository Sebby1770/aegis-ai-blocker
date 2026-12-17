import { passProblem } from './pass.js'

const el = id => document.getElementById('pass-' + id)
const editor = el('editor')
const site = document.getElementById('site')
let details, inspected, busy = false, timer, hadPass = false

function preview() {
  if (!details) return
  const { state, stored, pilot, checking, failed, next } = details
  const host = inspected?.host
  const running = !!stored.accessPass
  editor.hidden = running || !inspected?.blocked
  el('start').disabled = true
  if (editor.hidden) return
  const minutes = Number(new FormData(editor).get('minutes'))
  el('scope').textContent = 'Only ' + host + ' · HTTP and HTTPS on all ports. ' +
    (inspected.inherited ? 'The parent ' + inspected.match + ' stays blocked. ' : '') +
    'Subdomains and saved settings stay unchanged.'
  const conflict = passProblem(host, state, stored.focusSession, pilot)
  const warning = conflict || (failed ? 'Resolve pending policy changes above first.'
    : next && next < Date.now() + minutes * 60000
      ? 'Choose less time or wait for the scheduled change.' : '')
  el('warning').textContent = warning
  el('choices').hidden = !!conflict
  el('start').textContent = 'Allow for ' + minutes + ' min'
  el('start').disabled = busy || checking || !!warning
}

function tick() {
  const pass = details.stored.accessPass
  const remaining = Math.max(0, Math.ceil((pass.endsAt - Date.now()) / 1000))
  el('timer').textContent = Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0')
  el('progress').value = 1 - remaining / (60 * pass.minutes)
  if (remaining) return
  clearInterval(timer)
  el('timer').textContent = 'Checking…'
  void chrome.runtime.sendMessage({ type: 'aegis:reconcile' }).catch(() => {
    el('timer').textContent = 'Reopen to check'
  })
}

async function commit(raw) {
  if (busy) return
  busy = true
  el('end').disabled = true
  el('feedback').textContent = 'Checking browser rules…'
  preview()
  try {
    const result = await chrome.runtime.sendMessage({ type: 'aegis:pass', raw })
    if (!result?.ok) {
      el('feedback').textContent = result?.error || 'Unable to change this pass.'
      el('feedback').scrollIntoView({ block: 'center' })
    } else {
      el('feedback').textContent = raw.action === 'end' ? 'Pass ended. Browser rules checked. Reload affected tabs.' : ''
      if (raw.action === 'start') {
        // Discard pasted paths and query strings after approval.
        site.value = raw.host
        site.dispatchEvent(new Event('input'))
        window.scrollTo(0, 0)
        el('end').focus({ preventScroll: true })
      }
    }
  } catch {
    el('feedback').textContent = 'Reopen Aegis to check the current pass.'
  } finally {
    busy = false
    el('end').disabled = false
    preview()
  }
}

el('jump').onclick = () => {
  site.focus()
  site.select()
  if (!site.value) document.getElementById('trace').textContent = 'Enter a blocked site to preview a one-site pass. Checks stay on this device.'
  document.querySelector('.review').scrollIntoView({ block: 'start' })
}
editor.oninput = preview
editor.onsubmit = event => {
  event.preventDefault()
  preview()
  if (!el('start').disabled) void commit({
    action: 'start', revision: details.stored.receipt.revision,
    host: inspected.host, minutes: Number(new FormData(editor).get('minutes')),
  })
}
el('end').onclick = () => {
  const pass = details?.stored.accessPass
  if (pass) void commit({ action: 'end', revision: pass.revision })
}

export function previewPass(result) {
  inspected = result
  preview()
}

export function renderPass(context) {
  details = context
  const { stored, failed, checking, pilot, state } = context
  const pass = stored.accessPass
  clearInterval(timer)
  el('active').hidden = !pass
  el('jump').hidden = !!pass || failed || !!stored.focusSession || state.paused || pilot
  if (pass) {
    hadPass = true
    el('host').textContent = pass.host
    el('timer').textContent = failed ? 'Unconfirmed' : 'Checking…'
    el('progress').hidden = failed || checking
    el('end').disabled = busy
    if (!failed && !checking) {
      timer = setInterval(tick, 1000)
      tick()
    }
  } else if (hadPass && !failed && !checking) {
    hadPass = false
    el('feedback').textContent = 'Pass ended. Browser rules checked. Reload affected tabs.'
  }
  preview()
}
