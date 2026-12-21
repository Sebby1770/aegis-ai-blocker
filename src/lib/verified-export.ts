import { buildInventory, buildKit, inventoryBytes } from './export-kit'
import { buildExport, resolveRules, rulePack, type ExportFormat } from './blocklists'
import { fingerprint } from './file-digest'
import type { RulesSettings } from './rules-storage'

export class ExportChanged extends Error {}

// Pin the exact file the user reviewed. Neither checks nor hostnames belong in the request.
// Check the downloaded bytes independently, including responses from an older server.
export async function verifiedExport(
  id: string,
  settings: RulesSettings,
  token: string,
  signal: AbortSignal,
) {
  const { blocked, allowed } = resolveRules(settings)
  const expected = buildExport(settings.exportFormat, blocked, allowed)
  const bytes = await verifiedBytes(id, new TextEncoder().encode(expected).buffer, token, signal)
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export async function verifiedKit(
  id: string,
  settings: RulesSettings,
  token: string,
  signal: AbortSignal,
  formats: ExportFormat[],
) {
  const { bytes } = await buildKit(resolveRules(settings), formats)
  return verifiedBytes(id, bytes.buffer, token, signal, formats)
}

export async function verifyInventory(
  id: string,
  settings: RulesSettings,
  token: string,
  signal: AbortSignal,
) {
  const inventory = await buildInventory(resolveRules(settings))
  await verifiedBytes(id, inventoryBytes(inventory).buffer, token, signal, 'inventory')
  return inventory
}

async function verifiedBytes(
  id: string,
  expected: ArrayBuffer,
  token: string,
  signal: AbortSignal,
  formats?: ExportFormat[] | 'inventory',
) {
  const tag = '"' + (await fingerprint(expected)) + '"'
  const query = new URLSearchParams({ policyId: id })
  if (formats === 'inventory') query.set('inventory', '1')
  else if (formats) query.set('kit', formats.join(','))
  signal.throwIfAborted()
  const response = await fetch('/api/export?' + query, {
    headers: { Authorization: 'Bearer ' + token, 'If-Match': tag },
    cache: 'no-store',
    signal,
  })
  if (response.status === 412) throw new ExportChanged()
  if (response.status !== 200) throw new Error('Download failed.')
  if (
    response.headers.get('etag') !== tag ||
    response.headers.get('x-rule-pack-version') !== rulePack.version
  )
    throw new ExportChanged()
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength !== expected.byteLength || '"' + (await fingerprint(bytes)) + '"' !== tag)
    throw new ExportChanged()
  return bytes
}
