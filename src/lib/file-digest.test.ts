import { it, expect } from 'vitest'
import { buildExport } from './blocklists'
import { compareExport, fingerprint } from './file-digest'

it('compares the original bytes, including invisible changes of equal length', async () => {
  expect(await fingerprint('abc')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
  const text = 'This is a UTF-8 test. π\n'
  expect(await compareExport(new Blob([text]), text)).toMatchObject({
    match: true,
    expectedBytes: text.length + 1,
  })
  expect((await compareExport(new Blob([text.replace('π', 'λ')]), text)).match).toBe(false)
  expect((await compareExport(new Blob(['\ufeff' + text]), text)).match).toBe(false)
})
it('does not read a mismatched file into memory', async () => {
  const file = new Blob(['unrelated'])
  file.arrayBuffer = () => {
    throw new Error('Read an unrelated file')
  }
  expect((await compareExport(file, 'abc')).match).toBe(false)
})
it('accepts direct downloads for all supported formats', async () => {
  for (const format of ['adguard', 'plain', 'hosts', 'dnsmasq', 'safari'] as const) {
    const text = buildExport(format, ['example.com'], ['docs.example.com'])
    expect((await compareExport(new Blob([text]), text)).match).toBe(true)
  }
})
