import { buildExport, resolveRules, rulePack } from './blocklists'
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
  const tag = '"' + (await fingerprint(expected)) + '"'
  const response = await fetch('/api/export?policyId=' + encodeURIComponent(id), {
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
  if (
    bytes.byteLength !== new TextEncoder().encode(expected).length ||
    '"' + (await fingerprint(bytes)) + '"' !== tag
  )
    throw new ExportChanged()
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}
