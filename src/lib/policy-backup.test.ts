import { describe, expect, it } from 'vitest'
import { rulePack } from './blocklists'
import { createPolicyBackup, MAX_BACKUP_BYTES, parsePolicyBackup } from './policy-backup'
import { matchPolicyId } from './policies'
import { defaultSettings } from './rules-storage'

const now = new Date('2026-12-03T00:00:00.000Z')
describe('policy backups', () => {
  it('round-trips custom settings while reconciling the policy label', () => {
    const settings = { ...defaultSettings(), strictMode: true, allowDomains: ['claude.ai'], blockDomains: ['example.com'] }
    const restored = parsePolicyBackup(createPolicyBackup(settings, now))
    expect(restored.settings).toEqual({ ...settings, activePolicyId: matchPolicyId(settings) })
    expect(restored.createdAt).toBe(now.toISOString())
    expect(restored.warnings).toEqual([])
  })
  it('only exports the documented preference fields', () => {
    const extended = { ...defaultSettings(), access_token: 'secret', licensed: true, activeDomains: ['secret.example'] }
    const output = createPolicyBackup(extended, now)
    expect(output).not.toContain('secret')
    expect(output).not.toContain('licensed')
    expect(output).not.toContain('activeDomains')
  })
  it.each(['not json', 'null', '[]', '{}', '{"kind":"aegis-policy","version":2}'])('rejects malformed or unsupported backups: %s', (raw) => {
    expect(() => parsePolicyBackup(raw)).toThrow()
  })
  it('rejects mistyped settings instead of silently resetting the user', () => {
    const backup = JSON.parse(createPolicyBackup(defaultSettings(), now))
    backup.settings.strictMode = 'false'
    expect(() => parsePolicyBackup(JSON.stringify(backup))).toThrow('settings.strictMode')
  })
  it('bounds file size and exception list lengths', () => {
    expect(() => parsePolicyBackup(' '.repeat(MAX_BACKUP_BYTES + 1))).toThrow('too large')
    const backup = JSON.parse(createPolicyBackup(defaultSettings(), now))
    backup.settings.allowDomains = Array.from({ length: 2001 }, () => 'example.com')
    expect(() => parsePolicyBackup(JSON.stringify(backup))).toThrow('settings.allowDomains')
  })
  it('warns about category and pack changes and validates exceptions', () => {
    const backup = JSON.parse(createPolicyBackup(defaultSettings(), now))
    backup.rulePackVersion = '0.1.0'
    backup.settings.enabledCategories = { removed: false }
    backup.settings.allowDomains = ['HTTPS://CLAUDE.AI/path', 'claude.ai', 'not a domain']
    backup.settings.blockDomains = ['claude.ai', 'example.com']
    const result = parsePolicyBackup(JSON.stringify(backup))
    expect(result.settings.allowDomains).toEqual(['claude.ai'])
    expect(result.settings.blockDomains).toEqual(['example.com'])
    expect(Object.keys(result.settings.enabledCategories)).toEqual(rulePack.categories.map((category) => category.id))
    expect(result.warnings).toHaveLength(4)
  })
})
