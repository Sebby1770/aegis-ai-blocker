import { afterEach, describe, expect, it, vi } from 'vitest'
import * as desktop from '../desktop/desktop-rules'
import { compileImpact } from './impact'
import { defaultSettings } from './rules-storage'

afterEach(() => vi.restoreAllMocks())

describe('compiled policy snapshots', () => {
  it('defers desktop work, then expands the original policy exactly once', () => {
    const entries = vi.spyOn(desktop, 'desktopEntries')
    const draft = {
      ...defaultSettings(),
      enabledCategories: {},
      blockDomains: ['example.test', 'api.example.test'],
      allowDomains: ['api.example.test'],
      mustWork: ['www.api.example.test'],
    }
    const model = compileImpact(draft)
    expect(model.check('browser')[0].verdict).toBe('pass')
    expect(entries).not.toHaveBeenCalled()
    draft.blockDomains[0] = 'changed.test'
    draft.allowDomains.length = 0
    expect([...model.desktop]).toEqual(['example.test', 'www.example.test'])
    expect(model.trace('www.example.test', 'desktop').blocked).toBe(true)
    expect(model.differences).toEqual([])
    expect(entries).toHaveBeenCalledTimes(1)
  })

  it('reuses canonical host matches across targets without leaking verdicts or accepting malformed input', () => {
    const model = compileImpact({
      ...defaultSettings(),
      blockDomains: ['bücher.de'],
      allowDomains: ['api.bücher.de'],
    })
    const host = 'x.xn--bcher-kva.de'
    const path = 'https://X.BÜCHER.DE:9443/page?secret=yes'
    const browser = model.trace(path, 'browser')
    expect(browser).toMatchObject({ host, blocked: true, rule: 'xn--bcher-kva.de' })
    browser.rule = 'edited.test'
    expect(model.trace(host, 'desktop')).toMatchObject({ blocked: false, rule: '' })
    expect(model.trace(host, 'hosts').blocked).toBe(false)
    expect(model.trace(host, 'safari').blocked).toBe(true)
    expect(model.trace(host, 'adguard').rule).toBe('xn--bcher-kva.de')
    expect(model.trace(host, 'dnsmasq').unsupported).toBe(true)
    expect(model.trace(host, 'plain').unsupported).toBe(true)
    expect(() => model.trace('https://someone@' + host, 'browser')).toThrow('valid hostname')
    expect(model.trace('api.bücher.de', 'browser').blocked).toBe(false)
    expect(model.trace(host, 'browser').blocked).toBe(true)
  })
})
