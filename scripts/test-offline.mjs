// Exercise the real built service worker on loopback, with no production account.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'

const sw = await readFile('dist/sw.js', 'utf8')
const html = await readFile('dist/index.html', 'utf8')
const changed = html.replace('<head>', '<head><meta name="test-build" content="second">')
const digest = (data) => createHash('sha256').update(data).digest('base64')
let release = 'first'
let calls = 0
const server = await preview({
  preview: { host: '127.0.0.1', port: 0, open: false },
  plugins: [
    {
      name: 'offline-update-fixture',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = req.url.split('?')[0]
          if (path === '/api/offline-check' || path === '/assets/unlisted.txt') {
            res.setHeader('Cache-Control', 'no-store')
            return res.end('fixture-' + ++calls)
          }
          if (path === '/sw.js') {
            res.setHeader('Content-Type', 'application/javascript')
            res.setHeader('Cache-Control', 'no-store')
            // A bad deployment has an index hash that does not match the server.
            const updated = sw.replace(
              /aegis-shell-[a-f0-9]{64}/,
              'aegis-shell-' + createHash('sha256').update(release).digest('hex'),
            )
            return res.end(
              release === 'first' ? sw : updated.replace(digest(html), digest(changed)),
            )
          }
          if (path === '/index.html' && release === 'second') {
            res.setHeader('Content-Type', 'text/html')
            return res.end(changed)
          }
          next()
        })
      },
    },
  ],
})
const browser = await chromium.launch()
try {
  const root = server.resolvedUrls.local[0]
  const context = await browser.newContext({ viewport: { width: 390, height: 830 } })
  await context.route('**/*', (route) =>
    route.request().url().startsWith(root) ? route.continue() : route.abort(),
  )
  const page = await context.newPage()
  await page.addInitScript(() => {
    // Exercise the manual iPad fallback even when the host runs Linux.
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
  })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(root + 'app?code=private-callback#access_token=local-only')
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  const snapshot = () =>
    page.evaluate(async () => {
      const names = (await caches.keys()).filter((name) => name.startsWith('aegis-shell-'))
      const paths = (await (await caches.open(names[0])).keys()).map((req) =>
        req.url.slice(location.origin.length),
      )
      return { names, paths }
    })
  const initial = await snapshot()
  assert.equal(initial.names.length, 1)
  assert(initial.paths.includes('/index.html'))
  assert(initial.paths.includes('/app-icon-512.png'))
  assert(initial.paths.some((path) => path.includes('Impact-')))
  assert(!initial.paths.some((path) => /private-callback|[?#]|^\/api/.test(path)))

  const get = (path) => page.evaluate(async (path) => (await fetch(path)).text(), path)
  for (const path of ['/api/offline-check', '/assets/unlisted.txt']) {
    const first = await get(path)
    assert.match(first, /^fixture-/)
    assert.notEqual(first, await get(path))
  }
  // None of these lazy routes has been loaded yet.
  await context.setOffline(true)
  for (const route of ['app/impact', 'app/library', 'app/setup', 'app/planner', 'app/devices', 'app/lab', 'app/week', 'app/spaces', 'app/time', 'install']) {
    const response = await page.goto(root + route)
    assert(response.fromServiceWorker(), route)
    await page.locator('h1').first().waitFor()
    assert.notEqual(await page.locator('h1').first().innerText(), 'Page not found')
  }
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link',{name:'Download offline planner'}).click()
  ])
  assert.deepEqual(await readFile(await download.path()),await readFile('dist/Aegis-Planner.html'))
  const card = page.getByRole('region', { name: 'Aegis web app' })
  await card.getByText('Ready offline').waitFor()
  await assert.rejects(get('/api/offline-check'), /Failed to fetch/)
  assert.deepEqual(await snapshot(), initial)
  await context.setOffline(false)
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true })
    Object.assign(event, {
      prompt: async () => {
        document.body.dataset.prompted = 'true'
      },
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    })
    window.dispatchEvent(event)
  })
  await card.getByRole('button', { name: 'Install web app' }).click()
  assert.equal(await page.locator('body').getAttribute('data-prompted'), 'true')
  await card.getByText(/If your browser has no install option/).waitFor()
  await card.getByText('Add to Home Screen', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await card.getByText('Aegis web app installed').waitFor()

  await page.evaluate(async () => {
    await caches.open('unrelated-app')
  })
  const watchUpdate = () =>
    page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      const result = new Promise((resolve) =>
        reg.addEventListener(
          'updatefound',
          () => {
            const update = reg.installing
            update.addEventListener('statechange', () => {
              if (['installed', 'redundant'].includes(update.state)) resolve(update.state)
            })
          },
          { once: true },
        ),
      )
      await reg.update()
      return Promise.race([
        result,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('No worker update found')), 15000),
        ),
      ])
    })
  release = 'bad'
  assert.equal(await watchUpdate(), 'redundant')
  assert.deepEqual(await snapshot(), initial)
  release = 'second'
  assert.equal(await watchUpdate(), 'installed')
  await card.getByText(/Update ready/).waitFor()
  // An existing session and its lazy chunks must remain on the original build.
  assert.equal(await page.evaluate(async () => (await fetch('/index.html')).text()), html)
  assert.equal((await snapshot()).names.length, 2)
  await page.close()
  const reopened = await context.newPage()
  reopened.setDefaultTimeout(12000)
  await reopened.goto(root + 'app')
  await reopened.waitForFunction(async () => (await caches.keys()).length === 2)
  assert.equal(await reopened.locator('meta[name="test-build"]').getAttribute('content'), 'second')
  const remaining = await reopened.evaluate(async () => caches.keys())
  assert(remaining.includes('unrelated-app'))
  assert(!remaining.includes(initial.names[0]))
  assert.deepEqual(errors, [])
  console.log(
    'Verified fresh callback, offline routes, private request isolation, install controls and atomic updates.',
  )
} finally {
  await browser.close()
  await server.close()
}
