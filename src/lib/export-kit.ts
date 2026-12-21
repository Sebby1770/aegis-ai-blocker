import { strToU8, zipSync } from 'fflate'
import { buildExport, rulePack, type ExportFormat, type ResolvedRules } from './blocklists.js'

// Never use user input as a ZIP path. Stable names, order and timestamps make
// the same selection reproducible in the dashboard and the licensed API.
export const kitPaths = {
  adguard: 'adguard.txt',
  hosts: 'hosts.txt',
  dnsmasq: 'dnsmasq.conf',
  plain: 'domains.txt',
  safari: 'safari.json',
} satisfies Record<ExportFormat, string>
export const kitFormats = Object.keys(kitPaths) as ExportFormat[]

export function parseKit(selection: string) {
  if (selection.length > 64) return null
  const values = selection.split(',')
  const ordered = kitFormats.filter((key) => values.includes(key))
  return ordered.length === values.length && ordered.length > 0 ? ordered : null
}

async function prepareFiles(rules: ResolvedRules, formats: ExportFormat[]) {
  const selected = parseKit(formats.join(','))
  if (!selected) throw Error('Choose at least one valid format.')
  const archive: Record<string, Uint8Array> = {}
  const files = []
  for (const format of selected) {
    const name = kitPaths[format]
    const bytes = strToU8(buildExport(format, rules.blocked, rules.allowed))
    archive[name] = bytes
    const digest = await globalThis.crypto.subtle.digest('SHA-256', Uint8Array.from(bytes))
    const sha256 = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join(
      '',
    )
    files.push({ name, format, bytes: bytes.byteLength, sha256 })
  }
  const manifest = { schema: 1, packVersion: rulePack.version, files }
  return { archive, manifest }
}

export async function buildInventory(rules: ResolvedRules) {
  return (await prepareFiles(rules, kitFormats)).manifest
}

export function inventoryBytes(manifest: Awaited<ReturnType<typeof buildInventory>>) {
  return Uint8Array.from(strToU8(JSON.stringify(manifest, null, 2) + '\n'))
}

export async function buildKit(rules: ResolvedRules, formats: ExportFormat[]) {
  const { archive, manifest } = await prepareFiles(rules, formats)
  const { files } = manifest
  archive['manifest.json'] = inventoryBytes(manifest)
  archive['SHA256SUMS.txt'] = strToU8(
    files.map((file) => file.sha256 + '  ' + file.name + '\n').join(''),
  )
  // ZIP stores a local DOS timestamp. Use a fixed local day across time zones.
  const bytes = Uint8Array.from(
    zipSync(archive, { mtime: new Date(2000, 0, 15, 12, 0, 0), level: 6 }),
  )
  return { manifest, bytes }
}
