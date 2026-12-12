import { afterEach, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Arch } from 'electron-builder'
// @ts-expect-error The packager hook runs as native Node JavaScript.
import beforePack from './before-pack.cjs'
// @ts-expect-error The packager hook runs as native Node JavaScript.
import beforeBuild from './before-build.cjs'

const temporary: string[] = []
afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((folder) => rm(folder, { recursive: true, force: true })),
  )
})

it.each([
  ['darwin', Arch.arm64, 'mac-arm64', 'aegis-helper'],
  ['darwin', Arch.x64, 'mac-x64', 'aegis-helper'],
  ['win32', Arch.x64, 'win-x64', 'aegis-helper.exe'],
] as const)(
  'requires a nonempty helper for %s/%s before creating an installer',
  async (platform, arch, folder, executable) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aegis-packaging-test-'))
    temporary.push(root)
    const context = {
      electronPlatformName: platform,
      arch,
      packager: { projectDir: root },
    }
    await expect(beforePack(context)).rejects.toThrow('Missing native helper')
    const directory = path.join(root, 'desktop', 'bin', folder)
    await mkdir(directory, { recursive: true })
    const helper = path.join(directory, executable)
    await writeFile(helper, '')
    await expect(beforePack(context)).rejects.toThrow('Missing native helper')
    await writeFile(helper, 'fixture helper')
    await expect(beforePack(context)).resolves.toBeUndefined()
    const manifest = path.join(
      root,
      'desktop/app/desktop',
      'trust-' + platform + '-' + Arch[arch] + '.json',
    )
    expect(JSON.parse(await readFile(manifest, 'utf8')).sha256).toMatch(
      /^[a-f0-9]{64}$/,
    )
  },
)

it('refuses unsupported targets', async () => {
  await expect(
    beforePack({ electronPlatformName: 'linux', arch: Arch.x64 }),
  ).rejects.toThrow('Unsupported Aegis desktop target')
})

it('embeds both cleanup targets using native NSIS file paths', async () => {
  const script = await readFile('desktop/uninstall.nsh', 'utf8')
  const files = Array.from(script.matchAll(/File \/oname=AegisCleanup\.exe "([^"]+)"/g), (m) => m[1])
  expect(files.sort()).toEqual(
    ['arm64', 'x64'].map((arch) =>
      path.win32.join('${PROJECT_DIR}', 'desktop', 'bin', 'win-' + arch, 'aegis-helper.exe'),
    ),
  )
})

it('avoids collecting the web workspace when packaging the staged renderer', async () => {
  const appDir = await mkdtemp(path.join(os.tmpdir(), 'aegis-staged-test-'))
  temporary.push(appDir)
  const manifest = path.join(appDir, 'package.json')
  const app = { main: 'desktop/main.mjs' }
  await writeFile(manifest, JSON.stringify(app))
  await expect(beforeBuild({ appDir })).resolves.toBe(false)
  await writeFile(manifest, JSON.stringify({ ...app, dependencies: { stripe: '*' } }))
  await expect(beforeBuild({ appDir })).rejects.toThrow('dependency-free')
})
