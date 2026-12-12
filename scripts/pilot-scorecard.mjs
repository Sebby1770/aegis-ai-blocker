import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'

// Pilot operators enter coarse, anonymous observations only. Do not accept
// free text, hostnames, user IDs or arbitrary data that could end up in reports.
const duration = z.number().finite().nonnegative()
const observations = z.strictObject({
  attempts: z.array(
    z.strictObject({
      durationMs: duration.nullable(),
      targets: z.array(z.enum(['pass', 'fail', 'offline', 'pending', 'unknown'])).min(1),
      control: z.enum(['pass', 'fail', 'unknown']),
      falseSuccess: z.boolean(),
    }),
  ),
  setup: z.array(
    z.strictObject({
      unaided: z.boolean(),
      durationMs: duration.nullable(),
      explained: z.boolean(),
    }),
  ),
  recoveriesMs: z.array(duration.nullable()),
  rejected: z.int().nonnegative(),
  unsupported: z.int().nonnegative(),
  unexpectedDisclosures: z.int().nonnegative(),
  requiredToolFailures: z.int().nonnegative(),
  lostRecovery: z.boolean(),
  teams: z.array(z.enum(['committed', 'declined', 'undecided'])),
  comparisons: z.array(
    z.strictObject({
      existingMs: duration.positive(),
      aegisMs: duration,
      existingMisses: z.int().nonnegative(),
      aegisMisses: z.int().nonnegative(),
    }),
  ),
  costs: z
    .strictObject({ personWeeks: duration, loadedWeeklyAUD: duration, externalAUD: duration })
    .nullable(),
})
function percentile(values, ratio) {
  if (!values.length) return null
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * ratio) - 1]
}
function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[Math.floor((values.length - 1) / 2)] + sorted[Math.floor(values.length / 2)]) / 2
}
export function score(input) {
  const data = observations.parse(input)
  const stops = []
  if (data.unexpectedDisclosures) stops.push('Unexpected data transmission')
  if (data.requiredToolFailures) stops.push('Unexplained change to a required tool')
  if (data.lostRecovery) stops.push('Recovery lost')
  if (data.attempts.some((a) => a.falseSuccess)) stops.push('False success')
  const success = (a) =>
    !a.falseSuccess &&
    a.durationMs !== null &&
    a.durationMs <= 300000 &&
    a.control === 'pass' &&
    a.targets.every((t) => t === 'pass')
  const setup = data.setup.slice(0, 20)
  const times = setup.filter((s) => s.unaided && s.durationMs !== null).map((s) => s.durationMs)
  const recovery = data.recoveriesMs.filter((n) => n !== null)
  const confirmed = data.attempts.filter(success).length
  const explained = setup.filter((s) => s.explained).length
  const paid = data.teams.filter((t) => t === 'committed').length
  const controls = median(data.comparisons.map((c) => c.existingMs))
  const paired = median(data.comparisons.map((c) => c.aegisMs))
  const misses = (key) => data.comparisons.reduce((sum, c) => sum + c[key], 0)
  const gates = {
    setup: setup.length === 20 && times.length >= 18 && median(times) < 180000 && explained >= 17,
    changes:
      data.attempts.length >= 100 && data.attempts.slice(0, 100).filter(success).length >= 95,
    recovery:
      recovery.length >= 30 &&
      percentile(recovery, 0.95) < 300000 &&
      recovery.length === data.recoveriesMs.length,
    comparison:
      controls !== null &&
      paired <= controls * 0.7 &&
      misses('aegisMisses') <= misses('existingMisses'),
    demand: data.teams.length >= 3 && paid >= 2,
  }
  return {
    recommendation: stops.length
      ? 'Pause expansion'
      : Object.values(gates).every(Boolean)
        ? 'Ready for manual review'
        : 'Hold for evidence',
    stops,
    gates,
    changes: {
      confirmed,
      total: data.attempts.length,
      unconfirmed: data.attempts.length - confirmed,
      rejected: data.rejected,
      unsupported: data.unsupported,
    },
    onboarding: { unaided: times.length, total: setup.length, medianMs: median(times), explained },
    recovery: {
      completed: recovery.length,
      pending: data.recoveriesMs.length - recovery.length,
      p95Ms: percentile(recovery, 0.95),
    },
    comparison: {
      count: data.comparisons.length,
      existingMedianMs: controls,
      aegisMedianMs: paired,
      existingMisses: misses('existingMisses'),
      aegisMisses: misses('aegisMisses'),
    },
    commitments: { paid, total: data.teams.length },
    costAUD: data.costs
      ? data.costs.personWeeks * data.costs.loadedWeeklyAUD + data.costs.externalAUD
      : null,
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    console.log(
      JSON.stringify(
        score(JSON.parse(await readFile(process.argv[2] ?? 'docs/pilot-input.json', 'utf8'))),
        null,
        2,
      ),
    )
  } catch {
    console.error(
      'Invalid pilot observations. Check the schema and include only anonymous outcomes.',
    )
    process.exitCode = 1
  }
}
