import { describe, expect, it } from 'vitest'
import path from 'node:path'
// @ts-expect-error Desktop runtime is shipped as native Node JavaScript.
import {
  APP_URL,
  checkedRevision,
  macElevationCommand,
  appleScriptString,
  assetPath,
  shellQuote,
  trustedDocument,
  validateDomains,
  validateSiteQuery,
  validateSiteReport,
  windowsArgument,
  windowsElevationScript,
} from './security.mjs'

describe('desktop trust boundary', () => {
  it('accepts only the local top-level app document origin', () => {
    expect(trustedDocument(APP_URL)).toBe(true)
    expect(trustedDocument(APP_URL + '#policies')).toBe(true)
    for (const url of [
      'https://app/index.html',
      'aegis://app.evil/index.html',
      'aegis://evil@app/index.html',
      'aegis://app:99/index.html',
      'aegis://app/assets/script.js',
      APP_URL + '?url=evil',
    ])
      expect(trustedDocument(url)).toBe(false)
  })
  it('bounds and validates every domain before native IPC', () => {
    expect(
      validateDomains(['work.example.com', 'example.com', 'example.com']),
    ).toEqual(['example.com', 'work.example.com'])
    for (const input of [
      null,
      {},
      ['example.com;whoami'],
      ['-example.com'],
      ['http://example.com'],
      ['localhost'],
      ['UPPER.example.com'],
      ['a'.repeat(64) + '.com'],
      Array(2001).fill('example.com'),
    ])
      expect(() => validateDomains(input)).toThrow()
  })
  it('serves assets only from the packaged renderer directory', () => {
    expect(assetPath('/app/dist', APP_URL)).toBe(
      path.resolve('/app/dist/desktop.html'),
    )
    expect(assetPath('/app/dist', 'aegis://app/assets/a.js')).toBe(
      path.resolve('/app/dist/assets/a.js'),
    )
    for (const url of [
      'file:///etc/passwd',
      'aegis://other/secret',
      'aegis://app/%2e%2e%2fsecret',
      'aegis://app/%5c..%5csecret',
      'aegis://app/%00',
    ])
      expect(() => assetPath('/app/dist', url)).toThrow()
  })
})

describe('native permission prompt argument escaping', () => {
  it('keeps shell punctuation and quotes inside literal Mac arguments', () => {
    expect(shellQuote("/a'b/$(touch nope)")).toBe("'/a'\\''b/$(touch nope)'")
    expect(appleScriptString('a"b\\c')).toBe('"a\\"b\\\\c"')
  })
  it('quotes Windows paths and PowerShell literals independently', () => {
    expect(windowsArgument('C:\\Aegis app\\policy.json')).toBe(
      '"C:\\Aegis app\\policy.json"',
    )
    expect(windowsArgument('a"b')).toBe('"a\\"b"')
    expect(windowsArgument('C:\\tail\\')).toBe('"C:\\tail\\\\"')
    const command = windowsElevationScript("C:\\a'b\\helper.exe", [
      'apply',
      "C:\\a'b\\policy.json",
    ])
    expect(command).toContain("-FilePath 'C:\\a''b\\helper.exe'")
    expect(command).toContain('-Verb RunAs -Wait -PassThru')
    expect(command).toContain('exit $process.ExitCode')
  })
})

it('runs only the copy checked after the administrator prompt', () => {
  const hash = 'a'.repeat(64)
  expect(checkedRevision(hash)).toBe(hash)
  for (const value of [null, '1', hash + 'x', 'Z'.repeat(64)]) {
    expect(() => macElevationCommand('/tmp/app', value, [])).toThrow()
  }
  const helper = "/Apps/Aegis' $(x)/helper"
  const command = macElevationCommand(helper, hash, ['disable', hash])
  expect(command).toContain('/bin/cp ' + shellQuote(helper))
  expect(command).toContain('/usr/bin/shasum -a 256')
  expect(command).toContain('trap ')
  expect(command.endsWith(`"$tmp/helper" 'disable' '${hash}'`)).toBe(true)
})

it('only admits bounded, ordered site queries and known mapping labels', () => {
  const invalid = [
    null,
    [],
    {},
    ['https://a.test/private'],
    ['a.test', 'a.test'],
    Array.from({ length: 101 }, (_, i) => i + '.example'),
  ]
  for (const input of invalid) expect(() => validateSiteQuery(input)).toThrow()
  expect(validateSiteQuery(['z.test', 'a.test'])).toEqual(['z.test', 'a.test'])
  const revision = 'a'.repeat(64)
  for (const data of [
    null,
    { revision, mappings: ['127.0.0.1'] },
    { revision, mappings: ['none', 'local'] },
    { mappings: ['custom'] },
  ])
    expect(() => validateSiteReport(data, 1)).toThrow()
  expect(
    validateSiteReport({ revision, mappings: ['mixed'], secret: 'private' }, 1),
  ).toEqual({ revision, mappings: ['mixed'] })
})
