import { describe, expect, it } from 'vitest'
import { createPolicyBackup } from '../lib/policy-backup'
import { defaultSettings } from '../lib/rules-storage'
import { previewDesktopBackup, readDesktopBackup } from './import-policy'

describe('desktop policy transfer', () => {
  it('keeps local requirements and exposes conflicting imports before changing anything', () => {
    const host = 'work.example'
    const current = { ...defaultSettings(), mustWork: [host, 'mail.example'] }
    const original = structuredClone(current)
    const incoming = readDesktopBackup(
      createPolicyBackup({
        ...defaultSettings(),
        blockDomains: [host],
        mustWork: ['mail.example'],
        mustBlock: [host],
      }),
    )
    const preview = previewDesktopBackup(current, incoming)
    expect(preview.settings.mustWork).toEqual([host, 'mail.example'])
    expect(preview.settings.mustBlock).toEqual([host])
    expect(preview.conflicts.length).toBeGreaterThan(0)
    expect(preview.changes.added).toEqual([host, 'www.work.example'])
    expect(current).toEqual(original)
    expect(incoming.settings.mustWork).toEqual(['mail.example'])
  })

  it('counts generated aliases toward the 2,000 entry helper limit', () => {
    const backup = (count: number) =>
      createPolicyBackup({
        ...defaultSettings(),
        enabledCategories: Object.fromEntries(
          Object.keys(defaultSettings().enabledCategories).map((id) => [id, false]),
        ),
        blockDomains: Array.from({ length: count }, (_, i) => 'team' + i + '.example'),
      })
    expect(readDesktopBackup(backup(1000)).settings.blockDomains).toHaveLength(1000)
    expect(() => readDesktopBackup(backup(1001))).toThrow(/2,000 desktop hostnames/)
  })
})
