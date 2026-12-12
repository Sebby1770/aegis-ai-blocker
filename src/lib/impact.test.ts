import { describe, expect, it } from 'vitest'
import baseline from '../../rules/baseline-2026-06-11.json'
import pack from '../../extension/rules/pack.json'
// @ts-expect-error Plain JavaScript from the installed extension.
import { inspectPolicy } from '../../extension/enforce.js'
import { canonicalHost, rulePack } from './blocklists'
import { compileImpact, impactReport, sharingCopy, catalog } from './impact'
import { settingsForPolicy, policies } from './policies'
import { createPolicyBackup, parsePolicyBackup } from './policy-backup'

const focus = settingsForPolicy(
  policies.find((p) => p.id === 'focus')!,
  'hosts',
)

describe('policy impact review', () => {
  it('preserves all 882 pinned decisions, including intentional suffix vs exact differences', () => {
    expect(rulePack.version).toEqual(baseline.version)
    expect(catalog.map((h) => h.host)).toEqual(baseline.hosts)
    let differences = 0,
      pairs = 0
    for (const p of policies) {
      const frozen = baseline.presets[p.id as keyof typeof baseline.presets]
      const config = settingsForPolicy(p, 'hosts')
      const extension = inspectPolicy(pack, config)
      const model = compileImpact(config)
      for (const [i, host] of baseline.hosts.entries()) {
        const web = model.trace(host, 'browser')
        expect(web.rule || null).toEqual(frozen.browser[i])
        expect(extension.trace(host).match || null).toEqual(frozen.browser[i])
        expect(model.trace(host, 'desktop').blocked).toBe(frozen.desktop[i] === '1')
        pairs++
      }
      differences += model.differences.length
    }
    expect([pairs, differences]).toEqual([882, 22])
  })
  it('identifies the source and keeps new assertions entirely separate from permissions', () => {
    const settings = { ...focus, mustWork: ['api.openai.com'], mustBlock: ['chatgpt.com'] }
    const view = compileImpact(settings)
    expect(view.check('browser')[0]).toMatchObject({
      verdict: 'conflict',
      rule: 'openai.com',
      source: 'OpenAI ChatGPT',
      id: 'chat/openai.com',
    })
    expect(view.differences).toHaveLength(6)
    expect(view.check('desktop').map((c) => c.verdict)).toEqual(['pass', 'pass'])
    expect(view.check('plain').map((c) => c.verdict)).toEqual(['unsupported', 'unsupported'])
    const excepted = compileImpact({ ...settings, allowDomains: ['api.openai.com'] })
    expect(excepted.differences).toHaveLength(5)
    expect(excepted.trace('nested.api.openai.com', 'browser').blocked).toBe(false)
    expect(excepted.trace('chat.openai.com', 'browser').blocked).toBe(true)
    expect(excepted.trace('notopenai.com', 'browser').blocked).toBe(false)
    expect(excepted.trace('www.openai.com', 'desktop').blocked).toBe(true)
    expect(excepted.trace('www.openai.com', 'hosts').blocked).toBe(false)
  })
  it('warns about normalized duplicates and rejects invalid tests without weakening requirements', () => {
    const raw = createPolicyBackup({
      ...focus,
      mustWork: ['WWW.BÜCHER.de.:443', 'www.xn--bcher-kva.de'],
    })
    const result = parsePolicyBackup(raw)
    expect(result.settings.mustWork).toEqual(['www.xn--bcher-kva.de'])
    expect(result.warnings).toHaveLength(1)
    expect(() =>
      parsePolicyBackup(
        createPolicyBackup({ ...focus, mustBlock: ['https://user:pass@example.test'] }),
      ),
    ).toThrow()
    expect(canonicalHost('https://例え.テスト:8443/foo')).toBe('xn--r8jz45g.xn--zckzah')
    for (const name of [
      'ftp://a.example',
      'https://foo..bar',
      'localhost',
      '127.1',
      'x.test@evil.com',
      'xn--.example',
      'x.test..',
    ])
      expect(canonicalHost(name)).toBeNull()
  })
  it('keeps private checks in local backups and strips them from reports and account copies', () => {
    const settings = {
      ...focus,
      mustWork: ['secret.example'],
      mustBlock: ['secret.example'],
      allowDomains: ['also-private.test'],
    }
    expect(parsePolicyBackup(createPolicyBackup(settings)).settings).toEqual(settings)
    expect(
      compileImpact(settings)
        .check('browser')
        .map((c) => c.verdict),
    ).toEqual(['pass', 'conflict'])
    expect(JSON.stringify(sharingCopy(settings))).not.toContain('secret')
    const report = JSON.stringify(impactReport(settings, 'browser'))
    expect(report).not.toMatch(/secret|private|example|also-private/)
    expect(impactReport(settings, 'browser').checks).toHaveLength(2)
  })
})
