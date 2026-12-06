const { stat } = require('node:fs/promises')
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
  const info = await stat(helper).catch(() => null)
  if (!info?.isFile() || info.size === 0)
    throw new Error(
      `Missing native helper for ${platform}/${arch}. ` +
        `Run desktop:helper with AEGIS_BUILD_PLATFORM=${platform} and ` +
        `AEGIS_BUILD_ARCH=${arch} before packaging this target.`,
    )
}
