// Shared by the extension, offline planner and account API. A timetable never
// carries personal sites or alters the policy used outside its windows.
import { readSchedule } from './schedule.js'

export const MAX_WEEK_BYTES = 8192

function exactKeys(obj, keys) {
  return !!obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key))
}

export function validateWeek(value, pack) {
  if (!exactKeys(value, ['kind', 'version', 'rulePackVersion', 'windows']) ||
    value.kind !== 'aegis-week' || value.version !== 1 ||
    !Array.isArray(value.windows) ||
    !value.windows.every(w => exactKeys(w, ['policyId', 'days', 'start', 'end']))) {
    throw Error('Choose a v1 Aegis week file with only times, days and presets.')
  }
  if (value.rulePackVersion !== pack.version)
    throw Error('The rule pack versions differ. Recreate the week with this version of Aegis.')
  return readSchedule({ version: 2, windows: value.windows }, pack)
}

export function readWeekFile(raw, pack) {
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > MAX_WEEK_BYTES)
    throw Error('Choose an Aegis week file up to 8 KB.')
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    throw Error('Could not read this week file. Choose a JSON file from Aegis.')
  }
  return validateWeek(value, pack)
}

export function weekDocument(plan, pack) {
  const valid = readSchedule(plan, pack)
  if (!valid) throw Error('Add at least one window before saving.')
  return { kind: 'aegis-week', version: 1, rulePackVersion: pack.version, windows: valid.windows }
}

export function writeWeekFile(plan, pack) {
  return JSON.stringify(weekDocument(plan, pack), null, 2) + '\n'
}
