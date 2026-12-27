import {
  clockLabel, inspectWeek, MAX_WINDOWS, readSchedule, scheduledState,
  scheduleWindow, suggestWindow, weekdays, weekSegments,
} from './schedule.js'
import { inspectPolicy } from './enforce.js'
import { MAX_WEEK_BYTES, readWeekFile, writeWeekFile } from './week-file.js'

const el = id => document.getElementById('weekly-' + id)
const when = time => new Date(time).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
const first = { policyId: 'focus', days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' }
const mondayFirst = [1, 2, 3, 4, 5, 6, 0]
const sampleWeek = [
  { ...first, end: '12:00' },
  { ...first, start: '13:00', policyId: 'workplace' },
  { days: [0, 6], start: '10:00', end: '14:00', policyId: 'creative-allowed' },
  { ...first, start: '21:00', end: '01:00', policyId: 'strict-no-ai' },
]
let pack, base, revision, signature, initial, draft, selected, locked, saved, checking
let busy = false
let reading = false, incoming = null
const fileHint = 'Transfer hours and presets only. Site names stay here.'
const changed = () => JSON.stringify(initial) !== JSON.stringify(draft)
export const editingSchedule = () => reading || busy || !!incoming || changed()

function element(tag, text = '') {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

const buttons = mondayFirst.map(day => {
  const button = element('button', weekdays[day].slice(0, 2))
  button.type = 'button'
  button.dataset.day = day
  button.title = weekdays[day]
  button.setAttribute('aria-label', weekdays[day])
  button.onclick = () => {
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'))
    edit()
  }
  el('days').append(button)
  return button
})

function name(id) {
  return pack.policies.find(policy => policy.id === id)?.name || 'Custom'
}

function dayLabel(days) {
  if (days.length === 7) return 'Every day'
  if (days.join() === '1,2,3,4,5') return 'Mon–Fri'
  if (days.join() === '0,6') return 'Sat–Sun'
  return mondayFirst.filter(day => days.includes(day)).map(day => weekdays[day].slice(0, 2)).join(' ') || 'No days'
}

function drawWeek(windows, dirty) {
  let duration = 0
  const labels = []
  const week = weekSegments(windows)
  const today = new Date().getDay()
  const rows = mondayFirst.map(day => {
    const row = element('div')
    row.className = 'weekly-day'
    row.dataset.today = String(day === today)
    const track = element('div')
    track.className = 'weekly-track'
    row.append(element('span', weekdays[day].slice(0, 3)), track)
    for (const { start, end, index } of week[day]) {
      duration += end - start
      const segment = element('span')
      segment.className = 'window-' + (index + 1) + (index === selected ? ' selected' : '')
      segment.style.left = start / 14.4 + '%'
      segment.style.width = (end - start) / 14.4 + '%'
      segment.title = weekdays[day] + ' · ' + clockLabel(start) + '–' + clockLabel(end) +
        ' · ' + name(windows[index].policyId)
      labels.push(segment.title)
      track.append(segment)
    }
    return row
  })
  el('bars').replaceChildren(...rows)
  el('bars').setAttribute('aria-label', labels.join('. '))
  el('total').textContent = Math.floor(duration / 60) + 'h ' +
    (duration % 60 ? duration % 60 + 'm ' : '') + 'per week'
  el('edit-state').textContent = dirty ? 'Unsaved' : saved ? 'Saved hours' : 'Preview'
  el('chart').removeAttribute('data-invalid')
}

function drawCards() {
  el('count').textContent = draft.length + ' of ' + MAX_WINDOWS + ' windows'
  el('selected').textContent = 'Window ' + (selected + 1) + ' preset'
  el('remove').hidden = draft.length === 1
  const focus = document.activeElement?.dataset.index
  const cards = draft.map((item, i) => {
    const button = element('button')
    button.type = 'button'
    button.dataset.index = i
    button.setAttribute('aria-pressed', String(i === selected))
    const heading = element('strong')
    const marker = element('b', i + 1)
    marker.className = 'window-' + (i + 1)
    heading.append(marker, name(item.policyId))
    const detail = element('small', dayLabel(item.days))
    detail.append(element('br'), (item.start || '–') + '–' + (item.end || '–') +
      (item.start > item.end ? ' +1' : ''))
    button.append(heading, detail)
    button.onclick = () => select(i, true)
    return button
  })
  el('windows').replaceChildren(...cards)
  if (focus !== undefined) cards[focus]?.focus({ preventScroll: true })
}

function select(index, focus = false) {
  selected = index
  const value = draft[index]
  el('policy').value = value.policyId
  el('start').value = value.start
  el('end').value = value.end
  for (const b of buttons) b.setAttribute('aria-pressed', String(value.days.includes(Number(b.dataset.day))))
  el('diff').open = false
  preview()
  if (focus) el('windows').children[index].focus({ preventScroll: true })
}

function edit() {
  el('feedback').textContent = ''
  draft[selected] = {
    days: buttons.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => Number(b.dataset.day)).sort(),
    start: el('start').value, end: el('end').value, policyId: el('policy').value,
  }
  preview()
}

function renderAgenda(plan, slot) {
  const changes = []
  for (let i = 0; i < 5; i++) {
    const row = element('li')
    const time = element('time', when(slot.next))
    time.dateTime = new Date(slot.next).toISOString()
    const target = slot.upcoming
    row.append(time, element('strong', target
      ? (plan.windows.indexOf(target) + 1) + ' · ' + name(target.policyId)
      : 'Normal · ' + name(base.activePolicyId)))
    changes.push(row)
    if (i !== 4) slot = scheduleWindow(plan, slot.next)
  }
  el('switches').replaceChildren(...changes)
}

let periods = []

// Keep the site test aligned with the saved hours and the proposed normal
// selection. Unsaved editor changes do not change the weekly site test.
export function traceWeek(host) {
  const panel = document.getElementById('week-trace')
  panel.hidden = !host || !periods.length
  const list = document.getElementById('week-periods')
  list.replaceChildren()
  if (panel.hidden) return
  const rows = periods.map(({ window, inspection }, i) => {
    const result = inspection.trace(host)
    const row = element('div')
    const label = element('span', window ? i + ' · ' + name(window.policyId) : 'Normal · ' + name(base.activePolicyId))
    if (window) label.append(element('small', dayLabel(window.days) + ' · ' + window.start + '–' + window.end +
      (window.start > window.end ? ' +1' : '')))
    if (result.match) label.append(element('small', result.source + ' · ' + result.match))
    const verdict = element('b', result.blocked ? 'Block' : 'No block')
    verdict.dataset.blocked = String(result.blocked)
    row.append(label, verdict)
    list.append(row)
    return result.blocked
  })
  document.getElementById('week-result').textContent = rows.every(value => value === rows[0])
    ? 'Same result across all scheduled policies'
    : 'Changes during the week · compare policies'
}

export function weekConflict(host, key) {
  const index = periods.findIndex(item => item.inspection.trace(host)?.blocked !== (key === 'mustBlock'))
  return index < 0 ? '' : index === 0 ? 'Normal policy' : 'Window ' + index
}

function preview() {
  const dirty = changed()
  const readonly = busy || locked || reading || !el('file-actions').hidden
  el('open').disabled = el('input').disabled = busy || locked || reading
  el('export').disabled = true
  el('example').hidden = !!saved || !el('forget').hidden || dirty ||
    !sampleWeek.every(window => pack.policies.some(policy => policy.id === window.policyId))
  el('example').disabled = readonly
  el('off').disabled = readonly
  el('reset').hidden = !dirty
  for (const control of [...buttons, el('policy'), el('start'), el('end'), el('remove'), el('reset'), el('forget')])
    control.disabled = readonly
  el('save').disabled = true
  el('add').disabled = true
  el('diff').hidden = true
  el('warning').hidden = true
  el('warning').textContent = ''
  el('next').textContent = ''
  el('clock').textContent = ''
  // Keep the editor in place while someone is typing an incomplete time.
  // Never display a stale plan as the preview of an invalid selection.
  el('chart').dataset.invalid = 'true'
  el('total').textContent = 'Check the hours'
  el('edit-state').textContent = 'Unsaved'
  el('bars').replaceChildren()
  el('bars').removeAttribute('aria-label')
  drawCards()
  try {
    const plan = readSchedule({ version: 2, windows: draft }, pack)
    drawWeek(plan.windows, dirty)
    const free = suggestWindow(plan.windows, pack)
    el('add').disabled = readonly || !free
    el('add').textContent = free ? '+ Add window' : draft.length === MAX_WINDOWS ? 'Limit reached' : 'Week full'
    const slot = scheduleWindow(plan)
    const entry = plan.windows[selected]
    const normal = periods[0]?.inspection ?? inspectPolicy(pack, { ...base, paused: false })
    const week = periods.length && !dirty
      ? periods.slice(1).map(p => p.inspection)
      : inspectWeek(plan, window => inspectPolicy(pack, scheduledState(base, window)))
    const savedRules = new Set(normal.resolved.blocked)
    const timedRules = new Set(week[selected].resolved.blocked)
    const added = [...timedRules].filter(host => !savedRules.has(host))
    const removed = [...savedRules].filter(host => !timedRules.has(host))
    el('clock').textContent = (entry.start > entry.end ? 'Ends the following day · ' : '') +
      'Local time · ' + Intl.DateTimeFormat().resolvedOptions().timeZone
    el('next').textContent = (slot.current ? name(slot.current.policyId) : name(base.activePolicyId)) +
      ' → ' + name(slot.upcoming?.policyId ?? base.activePolicyId) + ' · ' + when(slot.next)
    el('return').textContent = 'Normal policy · ' + name(base.activePolicyId) + '. ' +
      (base.paused ? 'Your pause takes priority.' : 'Scheduled presets replace it during these hours.')
    if (el('agenda').open) renderAgenda(plan, slot)
    el('diff').hidden = false
    el('changes').textContent = 'Window ' + (selected + 1) + ' vs normal · ' + (added.length || removed.length
      ? added.length + ' blocks added · ' + removed.length + ' removed' : 'No change to blocked domains')
    el('list').textContent = ['Added domain rules', added.join('\n') || 'None', '',
      'Removed domain rules', removed.join('\n') || 'None', '',
      'A parent rule can still cover a removed subdomain.'].join('\n')
    const issue = week.findIndex(result => result.conflicts.length)
    const conflict = normal.conflicts[0] || week[issue]?.conflicts[0]
    if (conflict) throw new Error((normal.conflicts.length ? 'Normal policy' : 'Window ' + (issue + 1)) +
      ' · ' + conflict.host + (conflict.key === 'mustWork' ? ' must keep working.' : ' must stay blocked.'))
    el('export').disabled = readonly
    el('save').disabled = readonly || checking || !revision
    return plan
  } catch (error) {
    el('warning').hidden = false
    el('warning').textContent = error.message
    if (el('chart').dataset.invalid) el('bars').textContent = error.message
    return null
  }
}

async function save(raw) {
  if (busy || locked) return
  busy = true
  preview()
  el('feedback').textContent = 'Checking browser rules…'
  try {
    const result = await chrome.runtime.sendMessage({ type: 'aegis:schedule', raw, revision })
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

// A week file is an editor draft only. It never writes a normal policy,
// exceptions, site checks, alarms or dynamic rules.
function fileStatus(message = fileHint) {
  incoming = null
  el('file-status').textContent = message
  el('file-actions').hidden = true
}
function loadFile(plan) {
  draft = plan.windows
  fileStatus('Week loaded for review. Check each window below. Browser rules are unchanged.')
  el('feedback').textContent = ''
  select(0, true)
}
el('open').onclick = () => el('input').click()
el('input').onchange = async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || reading || busy || locked) return
  const original = signature
  reading = true
  fileStatus('Reading the week on this device…')
  preview()
  try {
    if (file.size > MAX_WEEK_BYTES) throw new Error('Choose a week file up to 8 KiB.')
    const bytes = await file.arrayBuffer()
    if (locked || signature !== original) throw new Error('The schedule changed. Open the file again.')
    const week = readWeekFile(new TextDecoder('utf-8', { fatal: true }).decode(bytes), pack)
    if (changed() && JSON.stringify(week.windows) !== JSON.stringify(draft)) {
      incoming = week
      el('file-status').textContent = 'Replace your unsaved hours with this file for review?'
      el('file-actions').hidden = el('replace').hidden = false
      el('continue').focus()
    } else loadFile(week)
  } catch (error) {
    const message = error instanceof TypeError ? 'Choose a readable UTF-8 week file.' : error.message
    fileStatus('Week not loaded. ' + message)
    el('replace').hidden = true
    el('file-actions').hidden = locked
  } finally {
    reading = false
    preview()
  }
}
el('replace').onclick = () => {
  if (incoming && !locked) loadFile(incoming)
}
el('continue').onclick = () => {
  fileStatus()
  preview()
  el('open').focus()
}
el('export').onclick = () => {
  const plan = preview()
  if (!plan || el('export').disabled) return
  try {
    const file = new Blob([writeWeekFile(plan, pack)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = 'aegis-week.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    fileStatus('Week file prepared from the editor. Browser rules are unchanged.')
  } catch {
    fileStatus('Could not prepare the file. Review the hours and try again.')
  }
}
el('editor').addEventListener('input', event => {
  if (event.target !== el('input')) {
    fileStatus()
    edit()
  }
})
el('editor').onsubmit = event => {
  event.preventDefault()
  const plan = preview()
  if (plan && !el('save').disabled) void save(plan)
}
el('off').onclick = () => void save(null)
el('agenda').ontoggle = () => { if (draft && el('agenda').open) preview() }
el('example').onclick = () => {
  draft = structuredClone(sampleWeek)
  el('feedback').textContent = 'Sample loaded. Review each window before saving.'
  select(0, true)
}
el('add').onclick = () => {
  const next = suggestWindow(draft, pack)
  if (!next) return
  draft.push(next)
  el('feedback').textContent = ''
  select(draft.length - 1, true)
}
el('remove').onclick = () => {
  if (draft.length <= 1) return
  draft.splice(selected, 1)
  el('feedback').textContent = ''
  select(Math.min(draft.length - 1, selected), true)
}
el('reset').onclick = () => {
  draft = structuredClone(initial)
  el('feedback').textContent = 'Unsaved changes cleared.'
  select(0, true)
}
el('forget').onclick = async () => {
  try {
    await chrome.storage.local.remove('weeklyTemplate')
    el('feedback').textContent = 'Saved hours cleared.'
  } catch {
    el('feedback').textContent = 'Could not clear the saved hours.'
  }
}

export function renderSchedule(activePack, selection, stored, pending, failed) {
  pack = activePack
  base = selection
  revision = stored.receipt?.revision
  saved = stored.focusSchedule
  let plan, template
  try { plan = readSchedule(saved, pack) } catch { plan = null }
  try { template = readSchedule(stored.weeklyTemplate, pack) } catch { template = null }
  periods = []
  if (plan) {
    const inspections = inspectWeek(plan, window => inspectPolicy(pack, scheduledState(base, window)))
    periods = [
      { inspection: inspectPolicy(pack, { ...base, paused: false }) },
      ...plan.windows.map((window, i) => ({ window, inspection: inspections[i] })),
    ]
  }
  const normal = name(base.activePolicyId)
  const slot = scheduleWindow(plan)
  const invalid = !!saved && !plan
  const stale = !!plan && stored.appliedState?.nextChange !== slot.next
  const live = slot.active && !base.paused
  const hasPass = !!stored.accessPass || !!stored.passEndsAt
  locked = !!stored.focusSession || hasPass
  el('locked').textContent = hasPass ? 'End the access pass before editing the schedule.'
    : 'End the focus session before editing the schedule.'
  el('locked').hidden = !locked
  checking = pending && !failed
  el('badge').textContent = invalid || (plan && failed) ? 'Check' : !plan ? 'Off' : base.paused ? 'Paused'
    : pending || stale ? 'Checking' : live ? 'Active' : 'On'
  el('summary').textContent = invalid ? 'Unavailable preset or invalid times. Review settings.'
    : !plan ? template ? 'Saved hours are off · review to turn on' : 'Switch presets automatically'
    : failed ? 'Schedule unconfirmed. Review the error above.'
    : pending || stale ? 'Waiting for a fresh browser check'
    : base.paused ? 'Manual pause takes priority'
    : live ? name(slot.current.policyId) + ' until ' + when(slot.next)
    : name(slot.upcoming.policyId) + ' starts ' + when(slot.next)
  el('save').textContent = saved ? 'Save schedule' : 'Turn on schedule'
  el('off').hidden = !saved
  el('forget').hidden = !!saved || !stored.weeklyTemplate
  document.getElementById('weekly').dataset.live = String(live && !failed && !pending && !stale)
  document.getElementById('policy-hint').textContent = saved ? 'Outside scheduled hours · ' + normal : 'Applies to this browser'
  document.getElementById('schedule-import').hidden = !saved
  document.getElementById('policy-file').disabled = !!saved || locked
  const next = JSON.stringify([pack.version, plan, template, invalid])
  if (signature !== next || locked) fileStatus()
  if (signature !== next) {
    signature = next
    el('policy').replaceChildren(...pack.policies.map(policy => new Option(policy.name, policy.id)))
    initial = plan?.windows ?? template?.windows ?? [
      { ...first, policyId: pack.policies.some(p => p.id === first.policyId) ? first.policyId : pack.policies[0].id },
    ]
    draft = structuredClone(initial)
    select(slot.current ? plan.windows.indexOf(slot.current) : 0)
  } else preview()
}
