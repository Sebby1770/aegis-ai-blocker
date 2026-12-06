import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const platform = process.env.AEGIS_BUILD_PLATFORM || process.platform
const arch = process.env.AEGIS_BUILD_ARCH || process.arch
if (!['darwin', 'win32'].includes(platform) || !['arm64', 'x64'].includes(arch))
  throw new Error('Desktop builds support Mac/Windows arm64/x64 only.')
const folder = platform === 'darwin' ? 'mac' : 'win'
const executable = platform === 'win32' ? 'aegis-helper.exe' : 'aegis-helper'
const output = path.resolve('desktop', 'bin', `${folder}-${arch}`, executable)
await mkdir(path.dirname(output), { recursive: true })
const result = spawnSync(
  'go',
  ['build', '-trimpath', '-ldflags=-s -w', '-o', output, '.'],
  {
    cwd: path.resolve('desktop/helper'),
    stdio: 'inherit',
    env: {
      ...process.env,
      CGO_ENABLED: '0',
      GOOS: platform === 'win32' ? 'windows' : 'darwin',
      GOARCH: arch === 'x64' ? 'amd64' : arch,
    },
  },
)
if (result.status !== 0) process.exit(result.status || 1)
console.log(`Built ${folder}-${arch} native helper.`)
