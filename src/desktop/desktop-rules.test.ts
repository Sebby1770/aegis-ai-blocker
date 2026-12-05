import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../lib/rules-storage'
import {
  checkDesktopDomain,
  desktopDomains,
  sameDomains,
} from './desktop-rules'

describe('desktop protection', () => {
  it('expands www explicitly and keeps parent allow exceptions effective', () => {
    const settings = {
      ...defaultSettings(),
      enabledCategories: {},
      blockDomains: ['example.com', 'work.example.com'],
      allowDomains: ['work.example.com'],
    }
    expect(desktopDomains(settings)).toEqual(['example.com', 'www.example.com'])
  })
  it('reports exact installed hostnames, never wildcard coverage', () => {
    expect(
      checkDesktopDomain('https://example.com/path', ['example.com']).blocked,
    ).toBe(true)
    expect(checkDesktopDomain('www.example.com', ['example.com']).blocked).toBe(
      false,
    )
    expect(checkDesktopDomain('api.example.com', ['example.com']).blocked).toBe(
      false,
    )
    expect(checkDesktopDomain('not a domain', []).valid).toBe(false)
  })
  it('compares installed rules independently of order without mutating them', () => {
    const installed = ['b.com', 'a.com']
    expect(sameDomains(installed, ['a.com', 'b.com'])).toBe(true)
    expect(sameDomains(installed, ['a.com'])).toBe(false)
    expect(installed).toEqual(['b.com', 'a.com'])
  })
})
