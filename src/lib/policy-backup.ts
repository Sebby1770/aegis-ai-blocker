import { z } from 'zod'
import { canonicalHost, rulePack } from './blocklists'
import { matchPolicyId } from './policies'
import { parseSettings, type RulesSettings } from './rules-storage'

export const MAX_BACKUP_BYTES = 256 * 1024
const domainList = z.array(z.string().max(2048)).max(2000)
const requirements = z
  .array(
    z
      .string()
      .max(2048)
      .refine((name) => !!canonicalHost(name)),
  )
  .max(2000)
  .optional()
const backupSchema = z.object({
  kind: z.literal('aegis-policy'),
  version: z.literal(1),
  createdAt: z.iso.datetime(),
  rulePackVersion: z.string().min(1).max(100),
  settings: z.object({
    enabledCategories: z.record(z.string().max(100), z.boolean()),
    strictMode: z.boolean(),
    exportFormat: z.enum(['adguard', 'hosts', 'dnsmasq', 'plain', 'safari']),
    activePolicyId: z.string().max(100),
    allowDomains: domainList,
    blockDomains: domainList,
    mustWork: requirements,
    mustBlock: requirements,
  }),
})

export type PolicyImport = {
  settings: RulesSettings
  createdAt: string
  rulePackVersion: string
  warnings: string[]
}

// Only preference fields are backed up. Licenses, auth tokens, and the paid
// rule pack are never included, even if a context object is passed in.
export function createPolicyBackup(settings: RulesSettings, now = new Date()): string {
  const {
    enabledCategories,
    strictMode,
    exportFormat,
    activePolicyId,
    allowDomains,
    blockDomains,
    mustWork,
    mustBlock,
  } = settings
  return JSON.stringify(
    {
      kind: 'aegis-policy',
      version: 1,
      createdAt: now.toISOString(),
      rulePackVersion: rulePack.version,
      settings: {
        enabledCategories,
        strictMode,
        exportFormat,
        activePolicyId,
        allowDomains,
        blockDomains,
        mustWork,
        mustBlock,
      },
    },
    null,
    2,
  )
}

export function parsePolicyBackup(raw: string): PolicyImport {
  if (new TextEncoder().encode(raw).length > MAX_BACKUP_BYTES) {
    throw new Error('This file is too large. Choose an Aegis policy backup smaller than 256 KB.')
  }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw new Error('This file is not valid JSON. Choose a policy backup exported by Aegis.')
  }
  const result = backupSchema.safeParse(json)
  if (!result.success) {
    const first = result.error.issues[0]
    throw new Error(
      `This is not a supported Aegis policy backup. Check ${first?.path.join('.') || 'the file format'} and export the file again.`,
    )
  }
  const backup = result.data
  const settings = parseSettings(JSON.stringify(backup.settings))
  const warnings: string[] = []
  const knownCategories = new Set(rulePack.categories.map((category) => category.id))
  if (Object.keys(backup.settings.enabledCategories).some((id) => !knownCategories.has(id))) {
    warnings.push('Categories no longer in this rule pack were removed.')
  }
  if ([...knownCategories].some((id) => !(id in backup.settings.enabledCategories))) {
    warnings.push('New categories default to blocked. Review them after restoring.')
  }
  if (backup.rulePackVersion !== rulePack.version) {
    warnings.push(
      `This backup used rule pack ${backup.rulePackVersion}. Restoring uses the current pack, ${rulePack.version}.`,
    )
  }
  if (
    settings.allowDomains.length + settings.blockDomains.length !==
    backup.settings.allowDomains.length + backup.settings.blockDomains.length
  ) {
    warnings.push(
      'Invalid or duplicate exceptions were removed; allow rules take priority over matching block rules.',
    )
  }
  for (const key of ['mustWork', 'mustBlock'] as const) {
    if (settings[key]?.length !== backup.settings[key]?.length) {
      warnings.push('Duplicate requirements were combined after hostname normalization.')
    }
  }
  settings.activePolicyId = matchPolicyId(settings)
  return {
    settings,
    createdAt: backup.createdAt,
    rulePackVersion: backup.rulePackVersion,
    warnings,
  }
}
