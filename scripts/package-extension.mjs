import { mkdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const files = [
  'manifest.json',
  'background.js',
  'controller.js',
  'state.js',
  'enforce.js',
  'pack-validate.js',
  'config.js',
  'popup.html',
  'popup.css',
  'popup.js',
  'icons',
  'rules',
  'README.md',
]
await mkdir('release', { recursive: true })
const output = path.resolve('release/Aegis-Browser-Extension.zip')
const quote = (value) => `'${value.replaceAll("'", "''")}'`
const result =
  process.platform === 'win32'
    ? spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Compress-Archive -LiteralPath ${files.map(quote).join(',')} -DestinationPath ${quote(output)} -Force`,
        ],
        { cwd: 'extension', stdio: 'inherit' },
      )
    : spawnSync('/usr/bin/zip', ['-q', '-r', output, ...files], {
        cwd: 'extension',
        stdio: 'inherit',
      })
if (result.status !== 0) process.exit(result.status || 1)
console.log(`Packaged ${output}`)
