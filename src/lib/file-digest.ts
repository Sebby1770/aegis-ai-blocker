// Always compare original bytes. Decoding and re-encoding a file can hide
// a byte-order mark, malformed text or a line-ending change.
export async function fingerprint(input: string | ArrayBuffer) {
  if (!globalThis.crypto?.subtle)
    throw new Error('Open Aegis over HTTPS or localhost to compare files.')
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input
  const bytes = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function compareExport(file: Blob, text: string) {
  const expectedBytes = new TextEncoder().encode(text).byteLength
  const expected = await fingerprint(text)
  // Reject differently sized files before reading them, including arbitrarily
  // large inputs. A valid input is bounded by the exact size of the export.
  if (file.size !== expectedBytes) return { match: false, expectedBytes, expected }
  const actual = await fingerprint(await file.arrayBuffer())
  return { match: actual === expected, expectedBytes, expected, actual }
}
