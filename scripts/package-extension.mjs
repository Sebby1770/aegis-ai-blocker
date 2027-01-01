import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

// Allowlist files individually. Never include a private key, test or staged
// candidate that happens to be in the checkout, or append to an old archive.
const files = [
  'manifest.json',
  'background.js',
  'controller.js',
  'state.js',
  'space-file.js',
  'spaces.js',
  'spaces-ui.js',
  'spaces.css',
  'schedule.js',
  'schedule-ui.js',
  'time-finder.js',
  'time-goals.js',
  'time-query.js',
  'time-ui.js',
  'time.css',
  'week-file.js',
  'session.js',
  'session-ui.js',
  'routines.js',
  'routine-ui.js',
  'focus.css',
  'hostname.js',
  'release.js',
  'pass.js',
  'pass-ui.js',
  'pilot-store.js',
  'pilot.html',
  'pilot.css',
  'pilot.js',
  'enforce.js',
  'pack-validate.js',
  'config.js',
  'popup.html',
  'popup.css',
  'popup.js',
  'icons/icon-16.png',
  'icons/icon-48.png',
  'icons/icon-128.png',
  'rules/pack.json',
  'README.md',
].sort()
await mkdir('release', { recursive: true })
const name = 'Aegis-Browser-Extension.zip'
const output = path.resolve('release', name)
const staging = await mkdtemp(path.resolve('release', 'extension-'))
const archive = path.join(staging, name)
const windows = process.platform === 'win32'
try {
  for (const file of files) {
    const target = path.join(staging, file)
    await mkdir(path.dirname(target), { recursive: true })
    const content = await readFile(path.join('extension', file))
    await writeFile(target, file.endsWith('.png') ? content : content.toString('utf8').replaceAll('\r\n', '\n'))
    await utimes(target, 946684800, 946684800)
  }
  // Compress-Archive flattens individually named files, so include both
  // explicitly staged subdirectories as directories on Windows.
  const roots = [...new Set(files.map(file => file.split('/')[0]))]
  const result = windows
    ? spawnSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `$ErrorActionPreference = 'Stop'; Compress-Archive -LiteralPath ${roots.map(item => "'" + item + "'").join(',')} -DestinationPath '${name}'`,
      ], { cwd: staging, stdio: 'inherit' })
    : spawnSync('/usr/bin/zip', ['-q', '-X', name, ...files], {
        cwd: staging, stdio: 'inherit', env: { ...process.env, TZ: 'UTC' },
      })
  if (result.status !== 0) throw result.error ?? new Error('Extension packaging failed')
  const digest = createHash('sha256').update(await readFile(archive)).digest('hex')
  await rename(archive, output)
  await writeFile(output + '.sha256', digest + '  ' + name + '\n')
  console.log(`Packaged ${output} (SHA-256 ${digest})`)
} finally {
  await rm(staging, { recursive: true, force: true })
}
