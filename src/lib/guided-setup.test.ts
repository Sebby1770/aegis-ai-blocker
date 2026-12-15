import { expect, it } from 'vitest'
import {
  compareDrafts,
  prepareDraft,
  presetDraft,
  reviewDraft,
  transferProblem,
} from './guided-setup'
import { defaultSettings } from './rules-storage'

const base = defaultSettings()
const empty = { mustWork: '', mustBlock: '' }

it('keeps explicit rules, checks, format and the original draft when switching presets', () => {
  const source = {
    ...base,
    allowDomains: ['docs.example'],
    blockDomains: ['blocked.example'],
    mustWork: ['docs.example'],
    mustBlock: ['blocked.example'],
    exportFormat: 'hosts' as const,
  }
  const draft = prepareDraft(source, 'focus', {
    mustWork: 'https://DOCS.example:443/x?token=ignored\n\nhttps://bücher.example/a',
    mustBlock: 'WWW.blocked.example.',
  })
  expect(draft).toMatchObject({
    activePolicyId: 'focus',
    exportFormat: 'hosts',
    allowDomains: ['docs.example'],
    blockDomains: ['blocked.example'],
    mustWork: ['docs.example', 'xn--bcher-kva.example'],
    mustBlock: ['blocked.example', 'www.blocked.example'],
  })
  expect(source.mustWork).toEqual(['docs.example'])
  expect(JSON.stringify(draft)).not.toContain('token')
})
it.each([
  'private',
  'one.example two.example',
  'https://person:secret@docs.example/path',
  '127.0.0.1',
  '*.openai.com',
])('reports a bad line without saving a partial import for %s', (bad) => {
  expect(() =>
    prepareDraft(base, 'focus', { mustWork: 'ok.example\r\n\r\n' + bad, mustBlock: '' }),
  ).toThrow(/Keep working line 3/)
})
it('shows contradictory existing checks for editing and prevents advancing past them', () => {
  const both = { ...base, mustWork: ['one.example'], mustBlock: ['one.example'] }
  expect(presetDraft(both, 'focus').mustBlock).toEqual(['one.example'])
  expect(() => prepareDraft(both, 'focus', empty)).toThrow(/opposing/)
  expect(() =>
    prepareDraft(base, 'focus', { mustWork: 'https://work.example/a', mustBlock: 'WORK.EXAMPLE.' }),
  ).toThrow(/opposing/)
})
it('only offers the exceptions needed by the selected app after testing both kinds of requirements', () => {
  const draft = prepareDraft(base, 'focus', {
    mustWork: 'api.openai.com',
    mustBlock: 'chatgpt.com\nextra.example',
  })
  const browser = reviewDraft(draft, 'browser')
  const desktop = reviewDraft(draft, 'desktop')
  expect(browser.canResolve).toBe(true)
  expect(browser.proposed.allowDomains).toEqual(['api.openai.com'])
  expect(browser.proposed.blockDomains).toEqual(['extra.example'])
  expect(desktop.canResolve).toBe(true)
  expect(desktop.proposed.allowDomains).toEqual([])
  expect(draft.allowDomains).toEqual([])
  expect(draft.blockDomains).toEqual([])
  expect(reviewDraft(browser.proposed, 'browser').conflicts).toHaveLength(0)
})
it('refuses implicit www widening, competing checks and changes that would hide explicit rules', () => {
  const focus = presetDraft(base, 'focus')
  for (const changes of [
    { mustBlock: ['www.extra.example'] },
    { allowDomains: ['work.example'], mustBlock: ['chat.work.example'] },
    { blockDomains: ['extra.example'], mustWork: ['extra.example'] },
    { blockDomains: ['docs.openai.com'], mustWork: ['openai.com'] },
    { mustWork: ['openai.com'], mustBlock: ['api.openai.com'] },
  ]) {
    const review = reviewDraft({ ...focus, ...changes }, 'browser')
    expect(review.conflicts.length).toBeGreaterThan(0)
    expect(review.canResolve).toBe(false)
  }
})
it('shows both sides of a same-size replacement and exact desktop aliases', () => {
  expect(
    compareDrafts(
      { ...base, blockDomains: ['one.example'] },
      { ...base, blockDomains: ['two.example'] },
      'desktop',
    ),
  ).toEqual({
    added: ['two.example', 'www.two.example'],
    removed: ['one.example', 'www.one.example'],
  })
})
it('prevents oversized transfers and oversized batches', () => {
  const names = Array.from({ length: 2001 }, (_, i) => 'n' + i + '.example')
  expect(() => prepareDraft(base, 'focus', { mustWork: names.join('\n'), mustBlock: '' })).toThrow(
    /2,000/,
  )
  expect(transferProblem({ ...base, mustWork: names.slice(0, 500) }, 'browser', 0)).toBe('')
  expect(transferProblem({ ...base, mustWork: names.slice(0, 501) }, 'browser', 0)).toMatch(/500/)
  expect(transferProblem(base, 'desktop', 2001)).toMatch(/2,000/)
  const longNames = names.slice(0, 1900).map((name) => ('a'.repeat(60) + '.').repeat(3) + name)
  expect(transferProblem({ ...base, mustWork: longNames }, 'desktop', 10)).toMatch(
    /transfer limits/,
  )
})
