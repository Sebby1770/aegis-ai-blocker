import { importPolicy } from './state.js'
import { validateWeek, weekDocument } from './week-file.js'

export const MAX_SPACE_BYTES = 256 * 1024
const formats = ['hosts', 'adguard', 'dnsmasq', 'plain', 'safari']
function fields(value, required, optional = []) {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    required.every((k) => Object.hasOwn(value, k)) &&
    Object.keys(value).every((k) => required.includes(k) || optional.includes(k))
  )
}

// The file is a closed interchange format, never a dump of application state.
// In particular, never retain arbitrary extra metadata, credentials or URL paths.
export function readSpaceFile(raw, pack) {
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > MAX_SPACE_BYTES)
    throw Error('Choose an Aegis space file up to 256 KB.')
  let doc
  try {
    doc = JSON.parse(raw)
  } catch {
    throw Error('Choose a valid Aegis space JSON file.')
  }
  if (
    !fields(doc, ['kind', 'version', 'name', 'policy', 'week']) ||
    doc.kind !== 'aegis-space' ||
    doc.version !== 1
  )
    throw Error('Choose a v1 Aegis space file. Open standalone policies and weeks separately.')
  const { name, policy, week } = doc
  if (
    typeof name !== 'string' ||
    !name ||
    name.length > 48 ||
    name.trim() !== name ||
    /[\p{Cc}\p{Cs}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(name)
  )
    throw Error('Give the space a name of 1–48 characters on one line.')
  if (
    !fields(policy, ['kind', 'version', 'createdAt', 'rulePackVersion', 'settings']) ||
    !fields(
      policy.settings,
      [
        'enabledCategories',
        'activePolicyId',
        'strictMode',
        'exportFormat',
        'allowDomains',
        'blockDomains',
      ],
      ['mustWork', 'mustBlock'],
    ) ||
    !formats.includes(policy.settings.exportFormat)
  )
    throw Error('The space has missing or unsupported policy fields.')
  const timestamp = policy.createdAt
  if (
    typeof timestamp !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(timestamp) ||
    !Number.isFinite(Date.parse(timestamp)) ||
    new Date(timestamp).toISOString() !==
      timestamp.replace(/:\d\dZ$/, (m) => m.slice(0, -1) + '.000Z')
  )
    throw Error('The space has an invalid creation date.')
  // Reuse the same category, preset, hostname and 500-entry limits as Chromium.
  const next = importPolicy(JSON.stringify(policy), pack)
  if (next.mustWork.some((host) => next.mustBlock.includes(host)))
    throw Error('A site cannot be required to both work and stay blocked.')
  return {
    kind: 'aegis-space',
    version: 1,
    name,
    policy,
    week: week === null ? null : weekDocument(validateWeek(week, pack), pack),
  }
}
