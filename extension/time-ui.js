import { canonicalRules } from './controller.js'
import { canonicalHost } from './hostname.js'
import { sha256 } from './release.js'
import { editingSchedule } from './schedule-ui.js'
import { calendarEvent, choiceOffset, timeOffset } from './time-finder.js'
import { MAX_TIME_SITES, timeGoals } from './time-goals.js'
import { lastStart, policiesDuring, timeForecast } from './time-query.js'

const el = id => document.getElementById('time-' + id)
const dialog = el('dialog')
const form = el('form')
const hours = { all: [0, 1440], day: [480, 1200], night: [1200, 480] }
const minute = 60_000
const dayLabel = at => new Date(at).toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' })
const weekday = at => new Date(at).toLocaleDateString('en', { weekday: 'short' })
const clock = at => new Date(at).toTimeString().slice(0, 5)
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const stale = 'Your browser settings changed. Find times again using the latest rules.'
const unavailable = 'The current rules could not be confirmed. Reopen Aegis to check them.'
let current, signature, week, selected, day, expiry
let generation = 0
let openFromTab = location.hash === '#time-finder'
el('tab').hidden = openFromTab

function stamp(start, end) {
  const overnight = new Date(start).toDateString() !== new Date(end).toDateString()
  return clock(start) + ' – ' + clock(end) + (overnight ? ' ' + weekday(end) : '')
}

function make(tag, text) {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

function message(id, text = '') {
  el(id).textContent = text
  el(id).hidden = !text
}

function lock() {
  if (!current) return unavailable
  const { base, stored, pack, pending, failed, pilot } = current
  if (pilot) return 'Time finder needs a personal browser profile. A pilot pairing is active or could not be checked.'
  if (stored.accessPass || stored.passEndsAt) return 'Wait until the one-site pass ends to check your usual hours.'
  if (stored.focusSession) return 'Wait until the focus session ends to check your usual hours.'
  if (base.paused) return 'Resume your policy before looking for a time.'
  if (failed) return 'Check the browser rule error before looking for a time.'
  if (pending || !stored.receipt || stored.enforcementStatus !== 'applied')
    return 'Waiting for this browser to confirm your settings.'
  if (stored.receipt.packVersion !== pack.version || stored.appliedState?.digest !== stored.receipt.digest)
    return unavailable
  if (editingSchedule()) return 'Save or discard your schedule edits before looking for a time.'
  return ''
}

function clearResults() {
  generation++
  clearTimeout(expiry)
  week = selected = day = null
  el('actions').hidden = el('results').hidden = true
  el('info').open = false
  for (const field of ['details', 'days', 'runs', 'range', 'status', 'date']) el(field).replaceChildren()
  el('search').disabled = false
  el('scroll').scrollTop = 0
  message('notice')
}

function showForm() {
  const reason = lock()
  message('lock', reason)
  el('refresh').hidden = !reason || !current
  form.hidden = !!reason || !!week
  if (form.hidden) return
  el('custom').hidden = el('from').disabled = el('to').disabled = el('hours').value !== 'custom'
  const { base, pack, plan } = current
  const title = pack.policies.find(p => p.id === base.activePolicyId)?.name ?? 'Custom'
  el('profile').textContent = title + ' · ' + (plan ? 'Schedule on' : 'Schedule off')
  const count = base.mustWork.length + base.mustBlock.length
  el('shortcuts').hidden = !!(el('work').value.trim() || el('block').value.trim())
  el('saved').hidden = !count || count > MAX_TIME_SITES
}

export function renderFinder(context) {
  current = context
  const { pack, stored, base, plan, pending, failed, pilot } = current ?? {}
  const next = current && JSON.stringify([pack.version, stored.receipt?.revision, stored.receipt?.digest,
    base, plan, stored.focusSession, stored.passEndsAt, !!stored.accessPass, pending, failed, pilot])
  el('finder').disabled = !current
  if (dialog.open) {
    if (next !== signature || lock()) {
      if (week || el('search').disabled) message('warning', stale)
      clearResults()
    }
    showForm()
  }
  signature = next
  if (openFromTab && current) {
    openFromTab = false
    el('finder').click()
  }
}

// Refresh the same read-only popup snapshot before both search and export.
// This also catches pairing changes that don't emit storage events. Compare
// the installed rules with the receipt without triggering a reconciliation.
async function verify() {
  const previous = current
  await previous?.refresh()
  if (!current || previous === current || lock()) throw Error(lock() || unavailable)
  const { stored, pack } = current
  const [rules, sessions, digest] = await Promise.all([
    chrome.declarativeNetRequest.getDynamicRules(),
    chrome.declarativeNetRequest.getSessionRules(),
    sha256(JSON.stringify(pack)),
  ])
  if (sessions.length || digest !== stored.receipt.packDigest ||
    await sha256(canonicalRules(rules)) !== stored.receipt.digest ||
    (stored.appliedState?.nextChange ?? Infinity) <= Date.now()) throw Error(unavailable)
}

function renderChecks(parent, policy, label) {
  parent.append(make('h3', label))
  for (const check of policy.checks) {
    const row = make('div', '')
    const outcome = check.blocked ? 'Blocked' : 'Allowed'
    row.dataset.ok = String(check.ok)
    const why = check.match
      ? (check.source || 'Policy rule') + (check.inherited ? ' via ' + check.match : '')
      : 'No matching browser block'
    const detail = check.ok ? why : (check.blocked ? 'Needs access' : 'Needs a block') + ' · ' + why
    row.append(make('b', check.host), make('strong', outcome), make('span', detail))
    parent.append(row)
  }
}

function noMatch() {
  const segments = week.days.flatMap(d => d.segments)
  const fitting = segments.some(s => s.ok)
  const active = new Set(segments.map(s => week.rows[s.row]))
  const impossible = week.goals.find((_, i) => [...active].every(policy => !policy.checks[i].ok))
  const limited = fitting && el('hours').value !== 'all'
  el('date').textContent = 'Next 7 days'
  el('range').textContent = 'No ' + week.minutes + '-minute fit'
  el('status').textContent = week.longest
    ? 'The longest uninterrupted match is ' + week.longest + ' min.'
    : limited ? 'Your sites match only outside these hours.'
      : impossible ? impossible.host + (impossible.blocked ? ' stays allowed all week.' : ' stays blocked all week.')
        : 'The active policies never meet all your site goals together.'
  el('shorter').hidden = !week.longest
  el('shorter').textContent = 'Try ' + week.longest + ' min'
  el('any').hidden = !limited
  el('retry').hidden = !limited && !week.longest
  el('summary').textContent = 'How each policy treats your sites'
  el('info').open = true
  for (const policy of active)
    renderChecks(el('details'), policy, policy.title + (policy.ok ? ' · Fits' : ' · Conflict'))
  el('footnote').textContent = 'Only enabled browser rules count. Your policies and exceptions are unchanged.'
}

function selectTime() {
  generation++
  const start = selected.start + Number(el('offset').value) * minute
  const end = start + week.minutes * minute
  const periods = policiesDuring(week, start, end)
  el('date').textContent = dayLabel(start) + ' · ' + week.minutes + ' min'
  el('range').textContent = stamp(start, end)
  el('offset').setAttribute('aria-valuetext', dayLabel(start) + ' ' + clock(start) + choiceOffset(day, start))
  const count = week.goals.length
  const policy = periods.length === 1 ? periods[0].policy.title : periods.length + ' policy periods'
  el('status').textContent = count + (count === 1 ? ' site matches' : ' sites match') + ' · ' + policy
  el('summary').textContent = 'Why this time works'
  el('details').replaceChildren()
  for (const period of periods)
    renderChecks(el('details'), period.policy, period.policy.title + ' · ' + stamp(period.start, period.end))
  const startZone = timeOffset(start)
  const endZone = timeOffset(end)
  el('footnote').textContent = week.zone + ' · ' + startZone + (startZone !== endZone ? ' → ' + endZone : '') +
    '. The file adds “Focus time” with no site names. No rules change. Other filters may still block a site.'
  message('notice')
  clearTimeout(expiry)
  const expire = () => {
    el('export').hidden = true
    el('again').hidden = false
    message('notice', 'That start time has passed. Choose a later time or refresh.')
  }
  el('export').disabled = el('export').hidden = false
  el('again').hidden = true
  if (start <= Date.now()) expire()
  else expiry = setTimeout(expire, start - Date.now())
}

function selectPeriod(index) {
  selected = day.slots[index]
  for (const [i, button] of Array.from(el('runs').children).entries())
    button.setAttribute('aria-pressed', String(i === index))
  const last = lastStart(day, selected)
  el('offset').max = String((last - selected.start) / minute)
  el('offset').value = '0'
  el('first').textContent = clock(selected.start)
  el('last').textContent = clock(last)
  el('adjust').hidden = last === selected.start
  selectTime()
}

function selectDay(index) {
  day = week.days[index]
  for (const [i, button] of Array.from(el('days').children).entries())
    button.setAttribute('aria-pressed', String(i === index))
  el('runs').hidden = day.slots.length < 2
  el('runs').replaceChildren(...day.slots.map((slot, i) => {
    const button = make('button', stamp(slot.start, slot.until) + choiceOffset(day, slot.start))
    button.type = 'button'
    button.onclick = () => selectPeriod(i)
    return button
  }))
  selectPeriod(0)
}

function showTimes() {
  el('days').replaceChildren(...week.days.map((date, index) => {
    date.slots = week.slots.filter(slot => slot.start >= date.start && slot.start < date.end)
    const button = make('button', '')
    button.type = 'button'
    button.disabled = !date.slots.length
    button.setAttribute('aria-label', dayLabel(date.start) + (button.disabled
      ? ' · No matching start' : ' · First start ' + clock(date.slots[0].start)))
    button.append(make('span', weekday(date.start)), make('b', new Date(date.start).getDate()))
    button.onclick = () => selectDay(index)
    return button
  }))
  selectDay(week.days.findIndex(date => date.slots.length))
}

async function search() {
  if (!form.reportValidity()) return
  clearResults()
  const token = generation
  message('warning')
  try {
    const goals = timeGoals(el('work').value, el('block').value)
    el('work').value = goals.filter(g => !g.blocked).map(g => g.host).join('\n')
    el('block').value = goals.filter(g => g.blocked).map(g => g.host).join('\n')
    el('search').disabled = true
    await verify()
    if (!dialog.open || token !== generation) return
    const period = hours[el('hours').value] ?? [el('from').valueAsNumber / minute, el('to').valueAsNumber / minute]
    week = timeForecast(current, goals, Number(el('minutes').value), period)
    week.zone = zone()
    form.hidden = true
    el('choices').hidden = el('export').hidden = !week.slots.length
    el('again').hidden = el('retry').hidden = true
    el('results').hidden = el('actions').hidden = false
    if (week.slots.length) showTimes()
    else noMatch()
    el('range').focus({ preventScroll: true })
    el('scroll').scrollTop = 0
  } catch (error) {
    if (generation !== token) return
    clearResults()
    showForm()
    message('warning', error.message || unavailable)
  }
}

async function saveEvent() {
  const token = generation
  const start = selected.start + Number(el('offset').value) * minute
  el('export').disabled = true
  try {
    await verify()
    if (!dialog.open || token !== generation) return
    if (zone() !== week.zone || start <= Date.now()) throw Error('Refresh times before downloading.')
    const event = calendarEvent(start, start + week.minutes * minute)
    const url = URL.createObjectURL(new Blob([event], { type: 'text/calendar;charset=utf-8' }))
    const link = document.createElement('a')
    link.download = 'focus-time.ics'
    link.href = url
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    message('notice', 'Open focus-time.ics in your calendar to review the event.')
    el('notice').scrollIntoView({ block: 'nearest' })
  } catch (error) {
    if (token !== generation) return
    clearResults()
    showForm()
    message('warning', error.message || unavailable)
  } finally {
    if (token === generation) el('export').disabled = false
  }
}

function open(host) {
  dialog.showModal()
  showForm()
  if (host && !form.hidden) {
    el('work').value = host
    void search()
  } else if (!form.hidden) el('work').focus()
}
el('finder').onclick = () => open()
el('site').onclick = () => open(canonicalHost(document.getElementById('site').value))
el('close').onclick = () => dialog.close()
dialog.onclose = () => {
  clearResults()
  message('warning')
  form.reset()
}
form.onsubmit = event => {
  event.preventDefault()
  void search()
}
for (const field of [el('work'), el('block')]) {
  field.onchange = () => {
    field.value = field.value.split('\n').map(line => canonicalHost(line) ?? line).join('\n')
  }
}
form.oninput = () => {
  generation++
  el('search').disabled = false
  message('warning')
  showForm()
}
el('example').onclick = () => {
  el('work').value = 'github.com'
  el('block').value = 'chatgpt.com'
  void search()
}
el('saved').onclick = () => {
  el('work').value = current.base.mustWork.join('\n')
  el('block').value = current.base.mustBlock.join('\n')
  void search()
}
el('edit').onclick = () => {
  clearResults()
  showForm()
  el('work').focus()
}
el('offset').oninput = selectTime
el('shorter').onclick = () => {
  el('minutes').value = week.longest
  void search()
}
el('any').onclick = () => {
  el('hours').value = 'all'
  void search()
}
el('again').onclick = search
el('refresh').onclick = () => current?.refresh()
el('export').onclick = saveEvent
