import path from 'node:path'

export const APP_URL = 'aegis://app/index.html'
export const MAX_DOMAINS = 2000
const DOMAIN =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

export function validateDomains(input) {
  if (!Array.isArray(input) || input.length > MAX_DOMAINS)
    throw new Error('Choose no more than 2,000 domains.')
  if (input.some((entry) => typeof entry !== 'string' || !DOMAIN.test(entry)))
    throw new Error(
      'A domain in this policy is invalid. Review your exceptions.',
    )
  return [...new Set(input)].sort()
}

export function trustedDocument(value) {
  try {
    const url = new URL(value)
    return (
      url.protocol === 'aegis:' &&
      url.hostname === 'app' &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.search &&
      url.pathname === '/index.html'
    )
  } catch {
    return false
  }
}

export function assetPath(root, value) {
  const url = new URL(value)
  if (
    url.protocol !== 'aegis:' ||
    url.hostname !== 'app' ||
    url.port ||
    url.username ||
    url.password
  )
    throw new Error('Invalid app origin')
  const decoded = decodeURIComponent(url.pathname)
  if (
    decoded.includes('\\') ||
    decoded.includes('\0') ||
    decoded.split('/').includes('..')
  )
    throw new Error('Invalid asset path')
  const name =
    decoded === '/index.html' || decoded === '/' ? '/desktop.html' : decoded
  const resolved = path.resolve(root, `.${name}`)
  if (!resolved.startsWith(path.resolve(root) + path.sep))
    throw new Error('Invalid asset path')
  return resolved
}

export function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`
}

export function appleScriptString(value) {
  return `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

export function powerShellLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

// Start-Process joins ArgumentList into one Windows command line. Every value
// is independently quoted with Windows CRT escaping before PowerShell sees it.
export function windowsArgument(value) {
  return `"${String(value)
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/g, '$1$1')}"`
}

export function windowsElevationScript(helper, args) {
  const argumentsValue = args.map(windowsArgument).join(' ')
  return `$ErrorActionPreference = 'Stop'; try { $process = Start-Process -FilePath ${powerShellLiteral(helper)} -ArgumentList ${powerShellLiteral(argumentsValue)} -Verb RunAs -Wait -PassThru; exit $process.ExitCode } catch { [Console]::Error.WriteLine('Administrator approval was cancelled or the helper could not start.'); exit 1 }`
}
