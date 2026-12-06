import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../lib/rules-storage'
import {
  checkDesktopDomain,
  desktopDomains,
  compareDesktopRules,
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
  it('distinguishes exact added, removed and unchanged rules regardless of order', () => {
    const installed = ['www.example.com', 'example.com', 'keep.com']
    const selected = ['keep.com', 'example.com', 'new.example.com']
    expect(compareDesktopRules(installed, selected)).toEqual({
      added: ['new.example.com'],
      removed: ['www.example.com'],
      kept: ['keep.com', 'example.com'],
    })
    expect(installed).toEqual(['www.example.com', 'example.com', 'keep.com'])
    expect(compareDesktopRules([], selected).added).toEqual(selected)
    expect(compareDesktopRules(installed, []).removed).toEqual(installed)
  })
})
