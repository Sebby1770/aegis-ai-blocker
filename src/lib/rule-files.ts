import { buildKit, type buildInventory } from './export-kit'
import { type ResolvedRules, type ExportFormat } from './blocklists'
import { fingerprint } from './file-digest'

export type Inventory = Awaited<ReturnType<typeof buildInventory>>
export type Verdict = 'match' | 'differs' | 'unreadable' | 'duplicate'
type SourceFile = Pick<File, 'size' | 'arrayBuffer'>
export type FileResult = { index: number; state: Verdict; format?: ExportFormat | 'zip' }

// Only read a file if its length could match. Never expand a user-provided archive.
// The ZIP is compared byte-for-byte with the selected reproducible export.
export async function matchFiles(
  files: SourceFile[],
  rules: ResolvedRules,
  inventory: Inventory,
  formats: ExportFormat[],
  signal: AbortSignal,
) {
  if (!files.length || files.length > 12) throw Error('Choose 1 to 12 files.')
  signal.throwIfAborted()
  const expected = new Map<string, ExportFormat | 'zip'>(
    inventory.files.map((f) => [f.sha256, f.format]),
  )
  const sizes = new Set(inventory.files.map((f) => f.bytes))
  if (formats.length) {
    const { bytes } = await buildKit(rules, formats)
    expected.set(await fingerprint(bytes.buffer), 'zip')
    sizes.add(bytes.length)
  }
  const checked = new Set<string>()
  const results: FileResult[] = []
  for (const [index, file] of files.entries()) {
    signal.throwIfAborted()
    if (!sizes.has(file.size)) {
      results.push({ index, state: 'differs' })
      continue
    }
    let bytes: ArrayBuffer
    try {
      bytes = await file.arrayBuffer()
    } catch {
      results.push({ index, state: 'unreadable' })
      continue
    }
    if (bytes.byteLength !== file.size) {
      results.push({ index, state: 'differs' })
      continue
    }
    const format = expected.get(await fingerprint(bytes))
    results.push({
      index,
      state: !format ? 'differs' : checked.has(format) ? 'duplicate' : 'match',
      format,
    })
    if (format) checked.add(format)
  }
  signal.throwIfAborted()
  return results
}

export function fileSummary(results: FileResult[], inventory: Inventory, formats: ExportFormat[]) {
  return {
    kind: 'aegis-rule-file-review',
    version: 1,
    pack: inventory.packVersion,
    compared: results.length,
    matched: results.filter((r) => r.state === 'match').map((r) => r.format),
    duplicates: results.filter((r) => r.state === 'duplicate').length,
    unreadable: results.filter((r) => r.state === 'unreadable').length,
    different: results.filter((r) => r.state === 'differs').length,
    archiveSelection: formats,
    scope: 'Matches the expected bytes only. Cannot confirm installation, source or site access.',
  }
}
