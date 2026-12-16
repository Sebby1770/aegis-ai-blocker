import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// Exercise real history, account reviews, approval, fetch and cancellation without
// credentials, a cloud backend, or a separate build of the application.
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  plugins: [
    {
      name: 'library-test-session',
      enforce: 'pre',
      transform(_code, id) {
        if (!id.endsWith('/src/lib/saas.tsx')) return
        return `
        import { SaasContext } from './saas-context'
        const value = {
          session: { user: { id: 'fixture' }, access_token: 'fixture' },
          configured: true, userEmail: 'test@example.com', licensed: true, showToast() {},
        }
        export function SaasProvider({ children }) {
          return <SaasContext.Provider value={value}>{children}</SaasContext.Provider>
        }
      `
      },
    },
  ],
})
await server.listen()
const root = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const pack = JSON.parse(await readFile('src/data/ai-services.json', 'utf8'))
const copy = {
  id: '6b19c75b-d450-4b1a-9559-48ded796f196',
  name: 'Saved',
  createdAt: new Date().toISOString(),
}
const release = Promise.withResolvers()
const uploads = []
const errors = []
const downloads = []
let exportsRequested = 0
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('download', (file) => downloads.push(file.suggestedFilename()))
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.href.startsWith(root)) return route.abort()
    if (url.pathname === '/api/policy-history') {
      if (request.method() === 'POST') {
        uploads.push(request.postDataJSON())
        if (uploads.length === 1) return route.fulfill({ status: 503 })
      }
      return route.fulfill({
        json: url.searchParams.has('id') ? { entry: copy } : { entries: [copy] },
      })
    }
    if (url.pathname === '/api/export') {
      exportsRequested++
      await release.promise
      return route.abort()
    }
    if (url.pathname.startsWith('/api/')) throw Error('Unexpected request ' + url.pathname)
    return route.continue()
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const see = (text) => page.getByText(text, { exact: false }).first().waitFor()
  const settings = async () => {
    await page.locator('[data-draft-status="saved"]').waitFor()
    return page.evaluate(() => JSON.parse(localStorage.getItem('aegis.rules.v2')))
  }
  await page.goto(root + 'app/impact')
  await page.getByLabel('Website to review').fill('api.openai.com')
  copy.backup = {
    kind: 'aegis-policy',
    version: 1,
    createdAt: copy.createdAt,
    rulePackVersion: pack.version,
    settings: await settings(),
  }
  await click('Add check')
  await click('Review allow exception')
  await click('Approve change')
  await page.getByRole('link', { name: 'Library', exact: true }).click()
  await click('Account')
  const name = page.getByLabel('Name this copy')
  const consent = page.getByRole('checkbox', { name: /Save the name/ })
  await name.fill('Original')
  await consent.check()
  await name.fill('Renamed')
  assert.ok(await button('Save').isDisabled())
  await consent.check()
  await click('Save')
  await button('Retry').waitFor()
  await consent.uncheck()
  assert.ok(await button('Retry').isDisabled())
  await consent.check()
  assert.ok(await button('Retry').isEnabled())
  await click('Undo edit') // Remove the approved exception.
  await consent.check()
  assert.ok(
    await button('Retry').isDisabled(),
    'Approving new fields must not authorize a stale payload',
  )
  await click('Redo edit')
  await consent.check()
  await click('Retry')
  await page.locator('.library-list[aria-busy=false]').waitFor()
  assert.equal(uploads.length, 2)
  assert.deepEqual(uploads[1], uploads[0])
  assert.equal(uploads[0].name, 'Renamed')
  assert.deepEqual(uploads[0].backup.settings.allowDomains, ['api.openai.com'])
  assert.doesNotMatch(JSON.stringify(uploads[0]), /mustWork|mustBlock/)

  await click('Undo edit') // Remove the exception.
  await click('Undo edit') // Remove the private check.
  await click('Review')
  const download = () => page.locator('.library-export').click()
  await Promise.all([page.waitForRequest('**/api/export?*'), download()])
  await click('Redo edit') // Restore the conflicting check while the export is pending.
  await see('Local checks changed')
  release.resolve()
  await download()
  await see('Your local requirements conflict')
  assert.equal(exportsRequested, 1)
  await click('Restore this policy')
  assert.deepEqual((await settings()).mustWork, ['api.openai.com'])
  assert.deepEqual(downloads, [])
  assert.deepEqual(errors, [])
  console.log(
    'Passed account approval, idempotent retry, download cancellation and private check preservation.',
  )
} finally {
  release.resolve()
  await browser.close()
  await server.close()
}
