import { canonicalHost } from './hostname.js'

const minute = 60_000
const maxLength = 240 * minute
const extension = 15 * minute
export const durations = [25, 50, 90]

// Only keep canonical hostnames, including an explicit www prefix. A temporary
// block for one subdomain must never silently expand to the parent.
export function sessionHosts(text) {
  const domains = new Set()
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    const host = canonicalHost(line)
    if (!host) throw new Error('Enter one website on line ' + (index + 1) + '.')
    domains.add(host)
    if (domains.size > 20) throw new Error('Use up to 20 extra sites per session.')
  }
  return [...domains]
}

function validateSelection(value, pack) {
  const { policyId, domains } = value
  if (policyId !== null && !pack.policies.some(policy => policy.id === policyId)) {
    throw new Error('This session preset is unavailable. End the session or choose a new preset.')
  }
  if (!Array.isArray(domains) || domains.length > 20 || domains.some(host => typeof host !== 'string' || canonicalHost(host) !== host)) {
    throw new Error('Use up to 20 valid site names for the session.')
  }
  if (!policyId && !domains.length) throw new Error('Add a site to block or choose a preset.')
  return { policyId, domains: [...new Set(domains)] }
}

export function readSession(value, pack, now = Date.now()) {
  if (value === null) return null
  const { startedAt, endsAt } = value ?? {}
  if (!Number.isSafeInteger(startedAt) || !Number.isSafeInteger(endsAt) || startedAt < 0 ||
      endsAt <= startedAt || endsAt - startedAt > maxLength || endsAt - now > maxLength) {
    throw new Error('Session timing is invalid. Check your clock and end the session.')
  }
  if (endsAt <= now) return null
  return { ...validateSelection(value, pack), startedAt, endsAt }
}

export function canExtend(session) {
  return session.endsAt + extension - session.startedAt <= maxLength
}

// Duration and expiry are decided by the worker. An older popup may not
// extend or end a session after another popup has changed the deadline.
export function updateSession(raw, previous, pack, now) {
  if (raw?.action === 'start') {
    if (previous) throw new Error('A session is already running.')
    if (!durations.includes(raw.minutes)) throw new Error('Choose a session length.')
    return { ...validateSelection(raw, pack), startedAt: now, endsAt: now + raw.minutes * minute }
  }
  if (!previous || previous.endsAt !== raw?.endsAt) throw new Error('Session changed. Check the timer again.')
  if (raw.action === 'end') return null
  if (raw.action !== 'extend' || !canExtend(previous)) throw new Error('Sessions can run for up to four hours.')
  return { ...previous, endsAt: previous.endsAt + extension }
}
