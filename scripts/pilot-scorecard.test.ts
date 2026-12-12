import { it, expect } from 'vitest'
import { score } from './pilot-scorecard.mjs'
import empty from '../docs/pilot-input.json'
it('holds an empty pilot and rejects identifying data', () => {
  expect(score(empty).recommendation).toBe('Hold for evidence')
  expect(() => score({ ...empty, host: 'private.example' })).toThrow()
})
it('keeps pending targets, failed controls and late recovery visible', () => {
  const attempt = { targets: ['pass'], durationMs: 2000, control: 'pass', falseSuccess: false }
  const result = score({
    ...empty,
    attempts: [
      attempt,
      { ...attempt, targets: ['pass', 'pending'] },
      { ...attempt, control: 'fail' },
      { ...attempt, durationMs: 300001 },
    ],
    recoveriesMs: [null, 100, 300],
  })
  expect(result.changes).toMatchObject({ confirmed: 1, total: 4, unconfirmed: 3 })
  expect(result.recovery).toEqual({ completed: 2, pending: 1, p95Ms: 300 })
})
it('stops after even a single false success despite passing numerical gates', () => {
  const good = {
    ...empty,
    attempts: Array(100).fill({
      targets: ['pass'],
      durationMs: 500,
      control: 'pass',
      falseSuccess: false,
    }),
    recoveriesMs: Array(30).fill(1000),
    setup: Array(20).fill({ unaided: true, durationMs: 6000, explained: true }),
    teams: ['committed', 'undecided', 'committed'],
    comparisons: [{ existingMs: 100, aegisMs: 70, existingMisses: 0, aegisMisses: 0 }],
  }
  expect(score(good).recommendation).toBe('Ready for manual review')
  good.attempts.push({ ...good.attempts[0], falseSuccess: true })
  expect(score(good).recommendation).toBe('Pause expansion')
})
