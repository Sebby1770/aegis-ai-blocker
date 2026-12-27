import { canonicalHost } from './hostname.js'
import { inspectPolicy } from './enforce.js'
import { scheduledState, weekdays, weekSegments } from './schedule.js'
import { editingSchedule } from './schedule-ui.js'
import { MAX_SPACE_BYTES } from './space-file.js'
import { prepareSpace, staleReview, writeBrowserSpace } from './spaces.js'

const el = id => document.getElementById('space-' + id)
const trigger = document.getElementById('spaces')
const dialog = el('dialog')
const make = (tag, content) => {
  const node = document.createElement(tag)
  node.textContent = content
  return node
}
const plural = (count, unit) => count + ' ' + unit + (count === 1 ? '' : 's')
const title = id => current.pack.policies.find(p => p.id === id)?.name ?? 'Custom'
const hours = plan => plan ? plural(plan.windows.length, 'window') : 'Schedule off'
const checkCount = base => base.mustWork.length + base.mustBlock.length
const dayNames = days => days.length === 7 ? 'Daily' : days.join('') === '12345' ? 'Mon–Fri'
  : days.join('') === '06' ? 'Sat–Sun' : days.map(d => weekdays[d].slice(0, 3)).join(', ')
const clock = w => dayNames(w.days) + ' · ' + w.start + '–' + w.end + (w.start > w.end ? ' +1' : '')
let current, signature, expiry, proposal, previous
let generation = 0, applying = false, reading = false
// A tab stays available while the user compares documents or switches apps.
// Only the static view path is recognized. Files always require a local choice.
let openFromTab = location.hash === '#spaces'
el('tab').hidden = openFromTab

function message(text = '', warning = false) {
  el('message').hidden = !text
  el('message').textContent = text
  el('message').classList.toggle('space-warning', warning)
  if (text) el('message').scrollIntoView({ block: 'nearest' })
}

function clearReview() {
  el('title').textContent = 'Spaces'
  generation++
  clearTimeout(expiry)
  proposal = null
  reading = false
  el('review').hidden = el('actions').hidden = el('restore').hidden = true
  el('apply').disabled = true
  el('home').hidden = false
  el('save').open = false
  el('exceptions').open = false
  el('include').checked = false
  el('name').value = ''
  el('file').value = el('site').value = ''
  for (const field of ['diffs', 'check-result', 'verdict', 'name-preview']) el(field).replaceChildren()
  el('scroll').scrollTop = 0
  message()
}

function showHome() {
  if (!current) return
  const { stored, plan, base, pending, failed } = current
  const pass = !!stored.accessPass || !!stored.passEndsAt
  const lock = pass ? 'End your access pass to use Spaces.'
    : stored.focusSession ? 'End your focus session to use Spaces.'
    : failed ? 'Check your browser rules before switching or saving a space.'
    : pending || !stored.receipt ? 'Waiting for the browser to confirm your settings.'
    : editingSchedule() ? 'Save or discard your schedule edits before switching spaces.' : ''
  el('lock').hidden = !lock
  el('lock').textContent = lock
  el('open').disabled = el('file').disabled = el('restore').disabled = !!lock || reading
  el('download').disabled = pending || failed || pass || !!stored.focusSession || !stored.receipt || reading
  el('restore').hidden = el('recovery').hidden = !previous
  const checks = checkCount(base)
  el('consent').hidden = !checks
  el('consent-text').textContent = 'Include ' + plural(checks, 'private site check')
  el('exceptions').hidden = !base.allowDomains.length && !base.blockDomains.length
  el('exception-list').replaceChildren()
  entries(el('exception-list'), 'Always allow', base.allowDomains)
  entries(el('exception-list'), 'Also block', base.blockDomains)
  el('current').textContent = title(base.activePolicyId)
  el('current-hours').textContent = (base.paused ? 'Paused · ' : '') + hours(plan) +
    ' · ' + plural(checkCount(base), 'site check')
}

function cancel(text) {
  clearReview()
  showHome()
  el('open').disabled ? el('close').focus() : el('open').focus()
  if (text) message(text, true)
}

export function renderSpaces(context) {
  current = context
  trigger.disabled = !current
  if (!current) {
    if (dialog.open && !applying) dialog.close()
    return
  }
  const { pack, stored, pending, failed, base, plan } = current
  const next = JSON.stringify([pack.version, stored.receipt?.revision, base, plan, stored.weeklyTemplate,
    stored.focusSession, stored.passEndsAt, stored.accessPass, pending, failed])
  if (previous && previous.revision !== stored.receipt?.revision) previous = null
  if (dialog.open && !applying) {
    if (next !== signature && (reading || proposal)) cancel(staleReview)
    else if (!proposal) {
      if (next !== signature && el('save').open) {
        el('include').checked = false
        message('The current setup changed. Review these settings again before saving.', true)
      }
      showHome()
    }
  }
  signature = next
  if (openFromTab) {
    openFromTab = false
    trigger.click()
  }
}

function entries(parent, label, items) {
  if (!items.length) return
  parent.append(make('strong', label + ' · ' + items.length), make('pre', items.join('\n')))
}

function disclosure(label, count) {
  const panel = document.createElement('details')
  const summary = make('summary', label)
  summary.append(make('span', count))
  panel.append(summary)
  return panel
}

function changeSet(label, before, after) {
  const a = new Set(before)
  const b = new Set(after)
  return { label, added: after.filter(x => !a.has(x)), removed: before.filter(x => !b.has(x)) }
}

function difference(label, before, after) {
  const block = changeSet('block rules', before.blocked, after.blocked)
  const allow = changeSet('allow rules', before.allowed, after.allowed)
  const added = block.added.length + allow.added.length
  const removed = block.removed.length + allow.removed.length
  const panel = disclosure(label, added || removed ? '+' + added + '  −' + removed : 'Same rules')
  for (const row of [block, allow]) {
    entries(panel, 'Added ' + row.label, row.added)
    entries(panel, 'Removed ' + row.label, row.removed)
  }
  if (!added && !removed) panel.append(make('p', 'No domain rule changes.'))
  return panel
}

// Two lanes per weekday let a saved plan and proposed plan be compared
// directly in local wall time. Text below gives exact times and presets.
function weekComparison(priorPlan, rows, normal) {
  const before = weekSegments(priorPlan?.windows ?? [])
  const after = weekSegments(rows.map(row => row.window))
  const total = week => {
    const minutes = week.flat().reduce((sum, span) => sum + span.end - span.start, 0)
    return Math.floor(minutes / 60) + 'h' + (minutes % 60 ? ' ' + minutes % 60 + 'm' : '')
  }
  const timeline = disclosure('Weekly schedule', total(before) + ' → ' + total(after))
  const chart = document.createElement('div')
  chart.className = 'space-chart'
  chart.setAttribute('aria-hidden', 'true')
  const legend = document.createElement('div')
  legend.append(make('span', 'Current'), make('span', 'Proposed'))
  chart.append(legend)
  const scale = document.createElement('div')
  scale.className = 'weekly-scale'
  scale.append(...['00', '06', '12', '18', '24'].map(x => make('span', x)))
  chart.append(scale)
  for (const day of [1, 2, 3, 4, 5, 6, 0]) {
    const row = make('div', weekdays[day].slice(0, 3))
    row.className = 'space-day'
    const lanes = document.createElement('div')
    for (const periods of [before[day], after[day]]) {
      const band = document.createElement('div')
      for (const { start, end } of periods) {
        const span = document.createElement('span')
        span.style.left = start / 14.4 + '%'
        span.style.width = (end - start) / 14.4 + '%'
        band.append(span)
      }
      lanes.append(band)
    }
    row.append(lanes)
    chart.append(row)
  }
  timeline.append(chart)
  if (priorPlan) {
    const old = disclosure('Current hours', plural(priorPlan.windows.length, 'window'))
    for (const w of priorPlan.windows) {
      const summary = make('p', title(w.policyId))
      summary.append(document.createElement('br'), clock(w))
      old.append(summary)
    }
    timeline.append(old)
  }
  if (rows.length) {
    timeline.append(make('p', 'Compare each proposed window with the new normal policy. +1 means the next day.'))
    for (const [i, row] of rows.entries()) {
      const detail = difference((i + 1) + ' · ' + title(row.window.policyId), normal.resolved, row.result.resolved)
      detail.firstElementChild.append(make('small', clock(row.window)))
      timeline.append(detail)
    }
  } else timeline.append(make('p', 'Normal policy applies all week.'))
  return timeline
}

function explainReview(review) {
  const { pack, stored } = current
  const { base, prior, plan, priorPlan, slot, priorSlot } = review
  const inspect = (state, window) => inspectPolicy(pack, window ? scheduledState(state, window) : state)
  const live = inspect(prior, prior.paused ? null : priorSlot.current)
  const oldNormal = inspect({ ...prior, paused: false })
  const normal = inspect(base)
  const rows = (plan?.windows ?? []).map((window, i) => ({
    name: 'Window ' + (i + 1), window, result: inspect(base, window),
  }))
  const active = slot.active ? rows[plan.windows.indexOf(slot.current)] : null
  const effective = active?.result ?? normal
  const future = [{ name: 'Normal hours', result: normal }, ...rows]
  const conflicts = future.flatMap(row => row.result.conflicts.map(c =>
    row.name + ' · ' + c.host + (c.key === 'mustWork' ? ' would be blocked' : ' would be allowed')))
  proposal.inspections = [{ name: 'Current rules', result: live }, ...future]
  el('name-preview').textContent = review.name
  el('label').textContent = 'Review space · ' + hours(plan)
  el('now').textContent = 'Now · ' + title(slot.current?.policyId ?? base.activePolicyId) +
    (slot.next ? ' until ' + new Date(slot.next).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '')
  const before = live.resolved, after = effective.resolved
  el('metrics').replaceChildren(...[
    ['Block rules', before.blocked.length, after.blocked.length],
    ['Allow rules', before.allowed.length, after.allowed.length],
    ['Site checks', checkCount(prior), checkCount(base)],
  ].map(([label, a, b]) => {
    const metric = make('span', label)
    metric.append(make('b', a + ' → ' + b))
    return metric
  }))
  const normalChange = prior.activePolicyId === base.activePolicyId && base.activePolicyId !== 'custom'
    ? 'Keeps ' + title(base.activePolicyId) + ' as the normal policy.'
    : 'Normal policy · ' + title(prior.activePolicyId) + ' → ' + title(base.activePolicyId) + '.'
  el('impact').textContent = normalChange + ' ' + (prior.paused ? 'Protection resumes. ' : '') +
    (plan ? (priorPlan || stored.weeklyTemplate ? 'Replaces saved hours and turns on this schedule.' : 'Turns on this schedule.')
      : priorPlan ? 'Turns off scheduling. Previous hours stay saved but inactive.'
      : stored.weeklyTemplate ? 'Saved hours stay inactive.' : 'No scheduled hours.')
  const kept = checkCount(prior)
  const added = checkCount(base) - kept
  el('private').textContent = 'Replaces your exceptions. ' +
    (kept ? 'Keeps ' + plural(kept, 'local site check') + '. ' : '') +
    (added ? 'Adds ' + plural(added, 'site check') + '. ' : '') +
    (proposal.backup ? 'Review the prior setup until the popup closes.' : 'This setup is too large for a recovery file.')
  const report = el('check-result')
  report.classList.toggle('space-warning', !!conflicts.length)
  report.replaceChildren(make('strong', conflicts.length ? plural(conflicts.length, 'conflict') + ' · cannot apply'
    : checkCount(base) ? 'Site checks pass in all periods' : 'No site checks to verify'))
  if (conflicts.length) {
    report.append(make('p', 'Review the site checks or update the file.'))
    const list = make('pre', conflicts.join('\n'))
    list.tabIndex = 0
    report.append(list)
  }
  const panels = [
    difference('Changes right now', before, after),
    difference('Normal hours', oldNormal.resolved, normal.resolved),
  ]
  if (rows.length || priorPlan) panels.push(weekComparison(priorPlan, rows, normal))
  const checks = disclosure('Exceptions and checks', 'Review')
  for (const [key, label] of [['allowDomains', 'Always allow'], ['blockDomains', 'Also block'],
    ['mustWork', 'Keep working'], ['mustBlock', 'Keep blocked']]) {
    const delta = changeSet(label, prior[key], base[key])
    const added = new Set(delta.added)
    entries(checks, label, [
      ...base[key].map(host => (added.has(host) ? '+ ' : '') + host),
      ...delta.removed.map(host => '− ' + host),
    ])
  }
  if (checks.childElementCount === 1) checks.append(make('p', 'No exceptions or site checks.'))
  panels.push(checks)
  el('diffs').replaceChildren(...panels)
  el('home').hidden = true
  el('actions').hidden = el('review').hidden = false
  el('apply').disabled = !!conflicts.length
  el('backup').hidden = el('backup-copy').hidden = !proposal.backup
  el('title').textContent = 'Review space'
  el('scroll').scrollTop = 0
  el('scroll').focus({ preventScroll: true })
  message()
}

el('site').onblur = () => {
  el('site').value = canonicalHost(el('site').value) ?? ''
  if (!el('site').value) el('verdict').replaceChildren()
}
el('site').oninput = () => {
  const host = el('site').value.trim()
  const target = el('verdict')
  target.replaceChildren()
  if (!host || !proposal) return
  for (const { name, result } of proposal.inspections) {
    const trace = result.trace(host)
    if (!trace) {
      target.textContent = 'Enter a hostname or website address.'
      return
    }
    const row = make('div', name)
    row.append(make('b', trace.blocked ? 'Block' : 'No block'))
    row.dataset.blocked = String(trace.blocked)
    if (trace.match) row.append(make('small', trace.source + ' · ' + trace.match))
    target.append(row)
  }
}

function saveFile(text) {
  const file = new Blob([text], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'aegis-space.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  message('Space file prepared. Keep it private.')
}

el('export').onsubmit = event => {
  event.preventDefault()
  if (el('download').disabled) return
  try {
    const { pack, base, plan } = current
    const selection = el('include').checked ? base : { ...base, mustWork: [], mustBlock: [] }
    saveFile(writeBrowserSpace(el('name').value, pack, selection, plan))
  } catch (error) { message(error.message, true) }
}

async function openSpace(file) {
  showHome()
  if (!file || el('open').disabled) return
  const id = ++generation
  reading = true
  showHome()
  message('Reading on this device…')
  try {
    if (file.size > MAX_SPACE_BYTES) throw Error('Choose a space up to 256 KB.')
    const raw = typeof file === 'string' ? file :
      new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    if (id !== generation) return
    const { pack, stored } = current
    const review = await prepareSpace(raw, pack, stored)
    if (id !== generation) return
    let backup
    try {
      backup = writeBrowserSpace('Previous setup', pack, review.prior, review.priorPlan)
    } catch { /* A browser setup may exceed the file size limit. */ }
    reading = false
    proposal = { file: raw, key: review.key, backup }
    explainReview(review)
    const boundary = Math.min(...[review.slot.next, review.priorSlot.next, review.prior.resumeAt].filter(Boolean))
    if (Number.isFinite(boundary)) expiry = setTimeout(() => {
      if (!applying) cancel(staleReview)
    }, Math.max(0, boundary - Date.now()))
  } catch (error) {
    if (id === generation) cancel(error instanceof TypeError ? 'Choose a readable UTF-8 space file.' : error.message)
  }
}

trigger.onclick = () => {
  clearReview()
  showHome()
  dialog.showModal()
}
dialog.oncancel = event => {
  if (applying || proposal) event.preventDefault()
  if (!applying && proposal) cancel()
}
dialog.onclose = clearReview
el('close').onclick = () => dialog.close()
el('cancel').onclick = () => cancel()
el('open').onclick = () => el('file').click()
el('file').onchange = event => {
  const file = event.target.files[0]
  event.target.value = ''
  void openSpace(file)
}
el('restore').onclick = () => void openSpace(previous?.file)
el('backup').onclick = () => saveFile(proposal.backup)
el('apply').onclick = async () => {
  if (!proposal || applying || el('apply').disabled) return
  const { file, key, backup } = proposal
  applying = true
  el('apply').disabled = el('close').disabled = el('cancel').disabled = true
  message('Applying and checking installed rules…')
  try {
    const response = await chrome.runtime.sendMessage({ type: 'aegis:space', raw: { file, key } })
    if (!response?.ok) throw Error(response?.error || 'Check your browser rules and review again.')
    previous = backup && { file: backup, revision: response.receipt.revision }
    cancel()
    message('Space applied. Browser rules verified. Reload affected tabs.')
  } catch (error) {
    cancel(error.message)
  } finally {
    applying = false
    el('close').disabled = el('cancel').disabled = false
  }
}
