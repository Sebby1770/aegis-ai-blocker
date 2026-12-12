// Real MV3 readback and main-frame traffic on a disposable Chromium profile.
// MAP *.test resolves to an ephemeral loopback server. No provider is contacted.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import pack from '../extension/rules/pack.json' with { type: 'json' }

const ext = resolve('extension')
const server = createServer((req, res) => {
  const name = req.headers.host.split(':')[0]
  res.writeHead(200, {
    'cache-control': 'no-store',
    'content-type': 'text/plain',
    'access-control-allow-origin': '*',
  })
  res.end('Aegis fixture ' + name)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const port = server.address().port
const evidence = []
let context
try {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [
      '--disable-extensions-except=' + ext,
      '--load-extension=' + ext,
      '--host-resolver-rules=MAP *.test 127.0.0.1',
      '--no-proxy-server',
      '--disable-background-networking',
    ],
  })
  const worker =
    context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 12000 }))
  const popup = await context.newPage()
  const errors = []
  popup.on('pageerror', (e) => errors.push(e.message))
  await popup.goto('chrome-extension://' + new URL(worker.url()).host + '/popup.html')
  const send = (type, raw) =>
    popup.evaluate(
      ([type, raw]) => chrome.runtime.sendMessage({ type: 'aegis:' + type, raw }),
      [type, raw],
    )
  const check = async (name, expected) => {
    const page = await context.newPage()
    try {
      const res = await page.goto('http://' + name + ':' + port + '/', { timeout: 5000 })
      assert.equal(res.status(), 200)
      assert.equal(await page.locator('body').innerText(), 'Aegis fixture ' + name)
      assert.equal(expected, 'reachable')
    } catch (error) {
      if (expected === 'blocked') assert.match(error.message, /net::ERR_BLOCKED_BY_CLIENT/)
      else if (expected === 'inconclusive')
        assert.match(error.message, /net::ERR_CONNECTION_REFUSED/)
      else throw error
    } finally {
      await page.close()
    }
  }
  async function round(phase, blocked = false) {
    await check('control.test', 'reachable')
    // Exercise an actual API request from a different origin, in addition to navigations.
    const client = await context.newPage()
    try {
      await client.goto('http://control.test:' + port + '/')
      const response = await client.evaluate(async (port) => {
        const result = await fetch('http://api.aegis.test:' + port + '/health', {
          signal: AbortSignal.timeout(5000),
        })
        return [result.status, await result.text()]
      }, port)
      assert.deepEqual(response, [200, 'Aegis fixture api.aegis.test'])
    } finally {
      await client.close()
    }
    await check('chat.aegis.test', blocked ? 'blocked' : 'reachable')
    evidence.push({
      phase,
      control: 'reachable',
      api: 'reachable',
      chat: blocked ? 'blocked' : 'reachable',
    })
  }
  const initial = await send('retry')
  assert.equal(initial.ok, true, JSON.stringify(initial))
  await round('baseline')
  const policy = pack.policies.find((p) => p.id === 'focus')
  const payload = {
    kind: 'aegis-policy',
    version: 1,
    rulePackVersion: pack.version,
    createdAt: new Date().toISOString(),
    settings: {
      activePolicyId: policy.id,
      strictMode: policy.strict,
      exportFormat: 'hosts',
      enabledCategories: Object.fromEntries(
        pack.services.map((s) => [s.category, policy.block.includes(s.category)]),
      ),
      allowDomains: ['api.aegis.test'],
      blockDomains: ['aegis.test'],
      mustWork: ['api.aegis.test'],
      mustBlock: ['chat.aegis.test'],
    },
  }
  const applied = await send('import', JSON.stringify(payload))
  assert.equal(applied.ok, true, JSON.stringify(applied))
  assert.notEqual(applied.receipt.digest, initial.receipt.digest)
  await round('applied', true)
  payload.settings.allowDomains = []
  const conflict = await send('import', JSON.stringify(payload))
  assert.equal(conflict.ok, false)
  assert.match(conflict.error, /must keep working/i)
  await round('conflict rejected', true)
  const start = performance.now()
  const undo = await send('undo')
  assert.equal(undo.ok, true, JSON.stringify(undo))
  assert.equal(undo.receipt.digest, initial.receipt.digest)
  assert.ok(undo.receipt.revision > applied.receipt.revision)
  await round('restored')
  const recoveryMs = Math.round(performance.now() - start)
  await popup.evaluate(() =>
    chrome.storage.local.set({ paused: true, blockDomains: ['chat.aegis.test'] }),
  )
  assert.equal((await send('retry')).ok, true)
  await round('paused with custom block', true)
  await new Promise((resolve) => {
    server.close(resolve)
    server.closeAllConnections()
  })
  await check('control.test', 'inconclusive')
  evidence.push({ phase: 'control unavailable', result: 'inconclusive' })
  assert.deepEqual(errors, [])
  const report = {
    browser: context.browser()?.version(),
    pack: pack.version,
    evidence,
    recoveryMs,
    receipts: [initial, applied, undo].map((r) => r.receipt),
  }
  await mkdir('output/proof', { recursive: true })
  await writeFile('output/proof/chromium.json', JSON.stringify(report, null, 2))
  console.log(
    'Passed Chromium fixture checks',
    evidence,
    'Recovery including recheck',
    recoveryMs,
    'ms',
  )
} finally {
  await context?.close()
  if (server.listening) server.close()
}
