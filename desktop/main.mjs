import { app, BrowserWindow, ipcMain, Menu, protocol, session } from 'electron'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import {
  APP_URL,
  appleScriptString,
  assetPath,
  checkedRevision,
  macElevationCommand,
  powerShellLiteral,
  trustedDocument,
  validateDomains,
  validateSiteQuery,
  validateSiteReport,
  windowsElevationScript,
} from './security.mjs'

const run = promisify(execFile)
const digest = (value) => createHash('sha256').update(value).digest('hex')
const dirname = path.dirname(fileURLToPath(import.meta.url))
const demo = !app.isPackaged && process.env.AEGIS_DESKTOP_DEMO === '1'
let demoDomains = []
let window
let pending = Promise.resolve()

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'aegis',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
])

const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
}
const csp =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'"

function helperPath() {
  const name =
    process.platform === 'win32' ? 'aegis-helper.exe' : 'aegis-helper'
  return app.isPackaged
    ? path.join(process.resourcesPath, 'helper', name)
    : path.join(
        dirname,
        'bin',
        `${process.platform === 'darwin' ? 'mac' : 'win'}-${process.arch}`,
        name,
      )
}

function powerShellPath() {
  return path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  )
}

async function verifiedHelper() {
  const helper = helperPath()
  const checksum = digest(await readFile(helper))
  if (!app.isPackaged) return checksum
  const file = 'trust-' + process.platform + '-' + process.arch + '.json'
  const trust = JSON.parse(await readFile(path.join(dirname, file), 'utf8'))
  if (trust.sha256 === checksum) return checksum
  const options = { timeout: 15000, windowsHide: true }
  if (process.platform === 'darwin' && /^[A-Z0-9]{10}$/.test(trust.team)) {
    await run(
      '/usr/bin/codesign',
      [
        '--verify',
        '--strict',
        '-R=anchor apple generic and certificate leaf[subject.OU] = "' +
          trust.team +
          '"',
        helper,
      ],
      options,
    )
  } else if (
    process.platform === 'win32' &&
    /^[0-9a-f]{40}$/i.test(trust.thumbprint)
  ) {
    const script =
      "$ErrorActionPreference = 'Stop'; $s = Get-AuthenticodeSignature -LiteralPath " +
      powerShellLiteral(helper) +
      "; if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Thumbprint -ne '" +
      trust.thumbprint +
      "') {exit 1}"
    await run(
      powerShellPath(),
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ],
      options,
    )
  } else throw new Error('The native helper does not match this installation.')
  if (digest(await readFile(helper)) !== checksum)
    throw new Error('Helper changed during verification.')
  return checksum
}

async function getStatus(error) {
  const base = {
    platform: process.platform,
    version: app.getVersion(),
    ...(demo ? { demo: true } : {}),
  }
  if (demo)
    return {
      ...base,
      enabled: demoDomains.length > 0,
      domains: demoDomains,
      revision: digest(JSON.stringify(demoDomains)),
      ...(error ? { error } : {}),
    }
  try {
    await verifiedHelper()
    const { stdout } = await run(helperPath(), ['status'], {
      timeout: 10000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    })
    const status = JSON.parse(stdout)
    const domains = validateDomains(status.domains)
    if (status.enabled !== Boolean(domains.length))
      throw new Error('Invalid helper response')
    return {
      ...base,
      enabled: status.enabled,
      revision: checkedRevision(status.revision),
      domains,
      ...(error ? { error } : {}),
    }
  } catch {
    return {
      ...base,
      enabled: false,
      domains: [],
      unavailable: true,
      error:
        error ||
        'Protection status could not be read. Reopen the app or reinstall the latest build.',
    }
  }
}

async function checkSites(input) {
  try {
    const names = validateSiteQuery(input)
    if (demo) {
      const fixtures = new Map([
        ['local.example', 'local'],
        ['redirect.example', 'custom'],
        ['mixed.example', 'mixed'],
      ])
      return {
        revision: (await getStatus()).revision,
        mappings: names.map((host) => fixtures.get(host) ?? 'none'),
      }
    }
    await verifiedHelper()
    // No elevation or temporary file. Use stdin to keep private hostnames
    // out of process listings, helper arguments and error messages.
    const task = run(helperPath(), ['check-sites'], {
      timeout: 10000,
      maxBuffer: 16 * 1024,
      windowsHide: true,
    })
    task.child.stdin.once('error', () => task.child.kill())
    task.child.stdin.end(JSON.stringify(names))
    const { stdout } = await task
    return validateSiteReport(JSON.parse(stdout), names.length)
  } catch {
    return null
  }
}

async function elevate(args) {
  const checksum = await verifiedHelper()
  if (process.platform === 'darwin') {
    const command = macElevationCommand(helperPath(), checksum, args)
    await run(
      '/usr/bin/osascript',
      [
        '-e',
        `do shell script ${appleScriptString(command)} with administrator privileges`,
      ],
      { timeout: 300000, maxBuffer: 64 * 1024 },
    )
  } else if (process.platform === 'win32') {
    // The Windows helper chooses the real system hosts location itself. This
    // PowerShell invocation only launches its fixed executable through UAC.
    const script = windowsElevationScript(helperPath(), args)
    const executable = powerShellPath()
    await run(
      executable,
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ],
      { timeout: 300000, maxBuffer: 64 * 1024, windowsHide: true },
    )
  } else throw new Error('This build supports Mac and Windows only.')
}

function authorize(event) {
  if (
    !window ||
    event.sender !== window.webContents ||
    event.senderFrame !== event.sender.mainFrame ||
    !trustedDocument(event.senderFrame?.url ?? '')
  )
    throw new Error('Untrusted desktop request')
}

function enqueue(operation) {
  const result = pending.then(operation)
  pending = result.catch(() => {})
  return result
}

async function changeProtection(domains, revision) {
  let directory
  try {
    const before = await getStatus()
    if (before.unavailable || !revision || before.revision !== revision) {
      return {
        ...before,
        error:
          'The installed rules changed after review. Check the differences before trying again.',
      }
    }
    if (demo) {
      demoDomains = domains ?? []
      return getStatus()
    }
    if (domains) {
      directory = await mkdtemp(
        path.join(app.getPath('temp'), 'aegis-request-'),
      )
      await chmod(directory, 0o700)
      const request = path.join(directory, 'policy.json')
      const body = JSON.stringify({ domains })
      await writeFile(request, body, {
        mode: 0o600,
        flag: 'wx',
      })
      await elevate(['apply', request, digest(body), revision])
    } else await elevate(['disable', revision])
    const status = await getStatus()
    const expected = domains ?? []
    if (
      !status.error &&
      JSON.stringify(status.domains) !== JSON.stringify(expected)
    ) {
      status.error =
        'Your device configuration changed before it could be confirmed. Review the current status and try again.'
    }
    return status
  } catch {
    return getStatus(
      'The change was not confirmed. Administrator approval may have been cancelled. Review the current status before trying again.',
    )
  } finally {
    if (directory)
      await rm(directory, { recursive: true, force: true }).catch(() => {})
  }
}

function createWindow() {
  window = new BrowserWindow({
    title: 'Aegis AI Blocker',
    width: 1120,
    height: 790,
    minWidth: 760,
    minHeight: 620,
    backgroundColor: '#f5f7f4',
    show: false,
    webPreferences: {
      preload: path.join(dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-frame-navigate', (event) =>
    event.preventDefault(),
  )
  window.webContents.on('will-attach-webview', (event) =>
    event.preventDefault(),
  )
  window.once('ready-to-show', () => window?.show())
  window.on('closed', () => {
    window = null
  })
  void window.loadURL(APP_URL)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (window) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
  })
  app
    .whenReady()
    .then(() => {
      if (!['darwin', 'win32'].includes(process.platform) && !demo)
        throw new Error('Unsupported desktop platform')
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(process.platform === 'darwin'
            ? [
                {
                  label: 'Aegis',
                  submenu: [
                    { role: 'about' },
                    { type: 'separator' },
                    { role: 'hide' },
                    { role: 'quit' },
                  ],
                },
              ]
            : []),
          {
            label: 'Edit',
            submenu: [
              { role: 'undo' },
              { role: 'redo' },
              { type: 'separator' },
              { role: 'cut' },
              { role: 'copy' },
              { role: 'paste' },
              { role: 'selectAll' },
            ],
          },
          {
            label: 'Window',
            submenu: [{ role: 'minimize' }, { role: 'close' }],
          },
        ]),
      )
      const root = path.join(app.getAppPath(), 'dist-desktop')
      protocol.handle('aegis', async (request) => {
        try {
          if (request.method !== 'GET')
            return new Response('Method not allowed', { status: 405 })
          const filename = assetPath(root, request.url)
          const type = mime[path.extname(filename)]
          if (!type) return new Response('Not found', { status: 404 })
          return new Response(await readFile(filename), {
            headers: {
              'Content-Type': type,
              'Content-Security-Policy': csp,
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'no-store',
            },
          })
        } catch {
          return new Response('Not found', { status: 404 })
        }
      })
      session.defaultSession.setPermissionRequestHandler(
        (_contents, _permission, callback) => callback(false),
      )
      session.defaultSession.setPermissionCheckHandler(() => false)
      ipcMain.handle('aegis:get-status', (event) => {
        authorize(event)
        return enqueue(() => getStatus())
      })
      ipcMain.handle('aegis:check-sites', (event, input) => {
        authorize(event)
        return enqueue(() => checkSites(input))
      })
      ipcMain.handle('aegis:apply', (event, input, revision) => {
        authorize(event)
        try {
          const domains = validateDomains(input)
          if (domains.length === 0)
            return enqueue(() =>
              getStatus(
                'Select at least one domain, or use Turn off protection.',
              ),
            )
          return enqueue(() => changeProtection(domains, revision))
        } catch (error) {
          return enqueue(() => getStatus(error.message))
        }
      })
      ipcMain.handle('aegis:disable', (event, revision) => {
        authorize(event)
        return enqueue(() => changeProtection(null, revision))
      })
      createWindow()
      app.on('activate', () => {
        if (!BrowserWindow.getAllWindows().length) createWindow()
      })
    })
    .catch(() => {
      app.quit()
    })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
