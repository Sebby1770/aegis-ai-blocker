import { expect, it } from 'vitest'
import { rulePack } from './blocklists'
import { comparePolicy } from './compare-policy'
import { catalog } from './impact'
import { defaultSettings } from './rules-storage'
import { expectedReceipt } from './receipt'

const base = defaultSettings()
const empty = {
  ...base,
  enabledCategories: Object.fromEntries(rulePack.categories.map((c) => [c.id, false])),
}

it('preserves recipient checks, deduplicates incoming checks and keeps both sources unchanged', () => {
  const local = {
    ...base,
    mustWork: ['local.example', 'shared.example'],
    mustBlock: ['parent.example'],
  }
  const incoming = {
    ...base,
    mustWork: ['shared.example', 'new.example'],
    blockDomains: ['parent.example'],
  }
  const before = structuredClone([local, incoming])
  const result = comparePolicy(local, incoming)
  expect(result.settings.mustWork?.toSorted()).toEqual([
    'local.example',
    'new.example',
    'shared.example',
  ])
  expect(result.settings.mustBlock).toEqual(['parent.example'])
  expect(result.checks).toEqual([{ field: 'mustWork', host: 'new.example' }])
  expect(result.plans.every((p) => p.ready)).toBe(true)
  expect([local, incoming]).toEqual(before)
})

it('rejects conflicting goals in either direction and caps the merged list at 2,000', () => {
  const host = 'www.private.example'
  for (const [a, b] of [
    ['mustWork', 'mustBlock'],
    ['mustBlock', 'mustWork'],
  ] as const) {
    expect(() => comparePolicy({ ...base, [a]: [host] }, { ...base, [b]: [host] })).toThrow(
      /opposing/,
    )
  }
  const names = Array.from({ length: 2000 }, (_, i) => 'n' + i + '.example')
  expect(() =>
    comparePolicy({ ...base, mustWork: [host] }, { ...base, mustWork: names }),
  ).toThrow(/2,000/)
})

it('flags competing checks separately for inherited browser rules and exact desktop entries', () => {
  const local = {
    ...base,
    mustWork: ['docs.private.example'],
    mustBlock: ['chat.private.example'],
  }
  const comparison = comparePolicy(local, { ...base, blockDomains: ['private.example'] })
  const [browser, desktop] = comparison.plans
  expect(browser).toMatchObject({
    target: 'browser',
    ready: false,
    conflicts: [{ host: 'docs.private.example', kind: 'mustWork', blocked: true }],
  })
  expect(desktop).toMatchObject({
    target: 'desktop',
    ready: false,
    conflicts: [{ host: 'chat.private.example', kind: 'mustBlock', blocked: false }],
  })
  const child = comparison.rows.find((row) => row.host === 'chat.private.example')
  expect(child).toMatchObject({ browser: true })
  expect(child).not.toHaveProperty('desktop')
})

it('records removals and additions for equal-size swaps including www aliases and custom rules', () => {
  const result = comparePolicy(
    { ...base, blockDomains: ['old.example'], allowDomains: ['saved.example'] },
    { ...base, blockDomains: ['new.example'], allowDomains: ['changed.example'] },
  )
  expect(result.changed).toBe(true)
  expect(result.rows.map(({ host, browser, desktop }) => [host, browser, desktop])).toEqual([
    ['new.example', true, true],
    ['old.example', false, false],
    ['www.new.example', true, true],
    ['www.old.example', false, false],
  ])
  expect(result.exceptions).toEqual([
    { host: 'saved.example', rule: 'allow', added: false },
    { host: 'changed.example', rule: 'allow', added: true },
    { host: 'old.example', rule: 'block', added: false },
    { host: 'new.example', rule: 'block', added: true },
  ])
})

it('surfaces high-risk catalog changes first and annotates their aliases with the service', () => {
  const result = comparePolicy(empty, { ...base, strictMode: true })
  expect(result.categories).toEqual(rulePack.categories)
  const risk = result.rows[0]!
  expect(risk.risk).toBe('high')
  expect(risk.service).toBeTruthy()
  expect(result.rows.at(-1)?.risk).not.toBe('high')
  const known = catalog.find((item) => item.risk === 'high' && !item.host.startsWith('www.'))!
  expect(result.rows.find((row) => row.host === 'www.' + known.host)).toMatchObject({
    service: known.service,
    risk: 'high',
    desktop: true,
  })
})

it('recognizes edits without a network effect and ignores checks already retained locally', () => {
  const local = { ...base, mustWork: ['team.example'] }
  expect(comparePolicy(local, base)).toMatchObject({ changed: false, checks: [], rows: [] })
  for (const incoming of [
    { ...base, exportFormat: 'hosts' as const },
    { ...base, allowDomains: ['safe.example'] },
    { ...base, mustWork: ['extra.example'] },
  ]) {
    expect(comparePolicy(local, incoming)).toMatchObject({ changed: true, rows: [] })
  }
})

it('recognizes a different browser readback when only allow ordering changes', async () => {
  const first = { ...base, allowDomains: ['a.example', 'b.example'] }
  const next = { ...base, allowDomains: ['b.example', 'a.example'] }
  expect((await expectedReceipt(first, 'browser')).digest).not.toBe(
    (await expectedReceipt(next, 'browser')).digest,
  )
  expect(await expectedReceipt(first, 'desktop')).toEqual(
    await expectedReceipt(next, 'desktop'),
  )
  expect(comparePolicy(first, next)).toMatchObject({
    changed: true,
    allowOrderChanged: true,
    exceptions: [],
    rows: [],
  })
  expect(comparePolicy(first, first).allowOrderChanged).toBe(false)
  expect(comparePolicy(first, { ...next, allowDomains: ['b.example'] }).allowOrderChanged).toBe(
    false,
  )
})
