import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, writeFile, stat } from 'node:fs/promises'
import path from 'node:path'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const platform = process.env.AEGIS_BUILD_PLATFORM || process.platform
const arch = process.env.AEGIS_BUILD_ARCH || process.arch
if (
  !['darwin', 'win32'].includes(platform) ||
  !['arm64', 'x64'].includes(arch) ||
  !/^\d+\.\d+\.\d+$/.test(version)
)
  throw new Error('Unsupported build target.')
const win = platform === 'win32'
const suffix = version + '-' + (win ? 'windows' : 'mac') + '-' + arch
const files = [
  'Aegis-Recovery-' + suffix + (win ? '.exe' : '.zip'),
  ...(win
    ? ['Aegis-' + suffix + '-setup.exe']
    : ['Aegis-' + suffix + '.dmg', 'Aegis-' + suffix + '.zip']),
  'Aegis-Browser-Extension.zip',
]
const lines = []
for (const name of files) {
  const file = path.resolve('release', name)
  if (!(await stat(file)).size) throw new Error('Empty release file: ' + name)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  lines.push(hash.digest('hex') + '  ' + name)
}
await writeFile(
  'release/SHA256SUMS-' + suffix + '.txt',
  lines.join('\n') + '\n',
)
