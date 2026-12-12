const { createHash } = require('node:crypto')
const { lstat, readFile, writeFile, mkdir } = require('node:fs/promises')
const path = require('node:path')
const { Arch } = require('electron-builder')

// electron-builder only warns when extraResources are missing. A desktop app
// without its native helper cannot enable or disable protection, so fail early.
module.exports = async function beforePack(context) {
  const platform = context.electronPlatformName
  const arch = Arch[context.arch]
  if (
    !['darwin', 'win32'].includes(platform) ||
    !['arm64', 'x64'].includes(arch)
  )
    throw new Error(`Unsupported Aegis desktop target: ${platform}/${arch}`)
  const folder = platform === 'darwin' ? 'mac' : 'win'
  const executable = platform === 'win32' ? 'aegis-helper.exe' : 'aegis-helper'
  const helper = path.join(
    context.packager.projectDir,
    'desktop',
    'bin',
    `${folder}-${arch}`,
    executable,
  )
  const info = await lstat(helper).catch(() => null)
  if (!info?.isFile() || info.size === 0)
    throw new Error(
      `Missing native helper for ${platform}/${arch}. ` +
        `Run desktop:helper with AEGIS_BUILD_PLATFORM=${platform} and ` +
        `AEGIS_BUILD_ARCH=${arch} before packaging this target.`,
    )

  // Keep the expected identity inside app.asar, separate from extraResources.
  // Signing changes native binary bytes, so signed builds pin a publisher.
  const trust = {}
  if (context.packager.config?.forceCodeSigning) {
    if (platform === 'darwin') {
      trust.team = process.env.APPLE_TEAM_ID
      if (!/^[A-Z0-9]{10}$/.test(trust.team ?? ''))
        throw new Error('Missing Mac signing team')
    } else {
      trust.thumbprint = process.env.AEGIS_SIGNING_THUMBPRINT
      if (!/^[0-9a-f]{40}$/i.test(trust.thumbprint ?? ''))
        throw new Error('Missing Windows signer')
    }
  } else {
    trust.sha256 = createHash('sha256')
      .update(await readFile(helper))
      .digest('hex')
  }
  const dir = path.join(
    context.packager.projectDir,
    'desktop',
    'app',
    'desktop',
  )
  await mkdir(dir, { recursive: true })
  await writeFile(
    path.join(dir, 'trust-' + platform + '-' + arch + '.json'),
    JSON.stringify(trust),
  )
}
