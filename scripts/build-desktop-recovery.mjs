import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const platform = process.env.AEGIS_BUILD_PLATFORM || process.platform
const arch = process.env.AEGIS_BUILD_ARCH || process.arch
if (!['darwin', 'win32'].includes(platform) || !['arm64', 'x64'].includes(arch))
  throw new Error('Unsupported recovery platform or architecture.')
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
if (!/^\d+\.\d+\.\d+$/.test(version))
  throw new Error('Expected a stable version.')
const win = platform === 'win32'
const name =
  'Aegis-Recovery-' + version + '-' + (win ? 'windows' : 'mac') + '-' + arch
const bundle = path.resolve(
  'desktop',
  'bin',
  'mac-' + arch,
  'Aegis Recovery.app',
)
const output = win
  ? path.resolve('release', name + '.exe')
  : path.join(bundle, 'Contents', 'MacOS', 'AegisRecovery')
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.status !== 0) throw new Error(command + ' failed.')
}
await mkdir(path.dirname(output), { recursive: true })
await mkdir('release', { recursive: true })
run(
  'go',
  [
    'build',
    '-trimpath',
    '-ldflags=-s -w -X main.recoveryMode=enabled' +
      (win ? ' -H windowsgui' : ''),
    '-o',
    output,
    '.',
  ],
  {
    cwd: path.resolve('desktop/helper'),
    env: {
      ...process.env,
      CGO_ENABLED: '0',
      GOOS: win ? 'windows' : 'darwin',
      GOARCH: arch === 'x64' ? 'amd64' : arch,
    },
  },
)
if (!win) {
  await writeFile(
    path.join(bundle, 'Contents', 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Aegis Recovery</string>
<key>CFBundleIdentifier</key><string>com.aegis.aiblocker.recovery</string>
<key>CFBundleExecutable</key><string>AegisRecovery</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>${version}</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>LSUIElement</key><true/>
</dict></plist>\n`,
  )
  run('/usr/bin/ditto', [
    '-c',
    '-k',
    '--keepParent',
    bundle,
    path.resolve('release', name + '.zip'),
  ])
}
console.log('Built recovery preview for', name)
