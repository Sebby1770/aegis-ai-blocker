import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../lib/rules-storage'
import {
  copyLimit,
  desktopLibraryKey,
  exportDraft,
  readCopies,
  sameDraft,
  updateCopies,
} from './desktop-library'
import { previewDesktopBackup, readDesktopBackup } from './import-policy'

function storage() {
  const records = new Map<string, string>()
  return {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
    removeItem: (key: string) => records.delete(key),
  }
}

describe('desktop library', () => {
  const settings = {
    ...defaultSettings(),
    allowDomains: ['work.example'],
    mustWork: ['work.example'],
  }
  const save = { action: 'save', name: '  Work  ', settings } as const

  it('requires matching exceptions and retained checks even when totals tie', () => {
    const left = { ...settings, blockDomains: ['two.example', 'one.example'] }
    expect(
      sameDraft(left, { ...left, blockDomains: ['one.example', 'two.example'], mustBlock: [] }),
    ).toBe(true)
    expect(sameDraft(left, { ...left, blockDomains: ['one.example', 'three.example'] })).toBe(false)
    expect(sameDraft(left, { ...left, mustWork: ['other.example'] })).toBe(false)
  })

  it('persists an independent named copy and deletes just that entry', () => {
    const store = storage()
    const current = structuredClone(settings)
    const [work] = updateCopies(store, { ...save, settings: current })
    current.allowDomains.push('another.example')
    const [home] = updateCopies(store, { ...save, name: 'Home' })
    expect(readCopies(store)).toEqual([home, work])
    expect(work.name).toBe('Work')
    expect(readDesktopBackup(work.backup).settings.allowDomains).toEqual(['work.example'])
    expect(updateCopies(store, { action: 'delete', id: work.id })).toEqual([home])
    updateCopies(store, { action: 'delete', id: home.id })
    expect(store.getItem(desktopLibraryKey)).toBeNull()
    expect(readCopies(store)).toEqual([])
  })

  it('does not silently replace, truncate or evict saved copies', () => {
    const store = storage()
    updateCopies(store, save)
    for (const name of ['   ', 'wOrK', 'x'.repeat(61)]) {
      expect(() => updateCopies(store, { ...save, name })).toThrow()
    }
    for (let n = 1; n < copyLimit; n++) updateCopies(store, { ...save, name: 'Study ' + n })
    const full = readCopies(store)
    expect(() => updateCopies(store, { ...save, name: 'One more' })).toThrow(/full/)
    expect(readCopies(store)).toEqual(full)
  })

  it('preserves an unreadable library and reports failed writes', () => {
    const store = storage()
    store.setItem(desktopLibraryKey, 'invalid')
    expect(() => updateCopies(store, save)).toThrow(/untouched/)
    expect(store.getItem(desktopLibraryKey)).toEqual('invalid')
    const unavailable = {
      ...storage(),
      setItem: () => {
        throw new Error('quota')
      },
    }
    expect(() => updateCopies(unavailable, save)).toThrow(/No saved copies changed/)
    expect(readCopies(unavailable)).toEqual([])
  })

  it('carries checks across switches and detects opposite goals', () => {
    const [work] = updateCopies(storage(), save)
    const current = { ...defaultSettings(), mustBlock: ['work.example'] }
    const preview = previewDesktopBackup(current, readDesktopBackup(work.backup))
    expect(preview.settings.mustBlock).toEqual(['work.example'])
    expect(preview.settings.mustWork).toEqual(['work.example'])
    expect(preview.conflicts).toMatchObject([{ host: 'work.example', kind: 'mustBlock' }])
    expect(current.allowDomains).toEqual([])
  })

  it('exports only importable settings, without bridge or session data', () => {
    const draft = { ...settings, accessToken: 'private-value', revision: 'installed-only' }
    const raw = exportDraft(draft)
    expect(raw).not.toMatch(/private-value|installed-only/)
    expect(readDesktopBackup(raw).settings).toMatchObject(settings)
    const tooMany = Array.from({ length: 1001 }, (_, i) => i + '.example')
    expect(() => exportDraft({ ...settings, blockDomains: tooMany })).toThrow(/2,000/)
  })
})
