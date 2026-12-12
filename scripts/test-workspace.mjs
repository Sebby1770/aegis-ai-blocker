import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const root = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const requests = [],
  errors = []
await mkdir('output/proof', { recursive: true })
try {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 920 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(6500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (
      !url.startsWith(root) ||
      url.includes('private-marker') ||
      route.request().postData()?.includes('private-marker')
    ) {
      requests.push(url)
      return route.abort()
    }
    return route.continue()
  })
  const byName = (name) => page.getByRole('button', { name, exact: true })
  const link = (name) => page.getByRole('link', { name, exact: true })
  const click = (name) => byName(name).click()
  const see = async (text) => page.getByText(text, { exact: false }).first().waitFor()
  const screenshot = (name) => page.screenshot({ path: 'output/proof/' + name + '.png' })
  const fit = async () =>
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= window.innerWidth &&
          [...document.querySelectorAll('.review-card,.impact-band,.nav-list,.workspace')].every(
            (el) => el.getBoundingClientRect().right <= window.innerWidth + 1,
          ),
      ),
      'Unexpected horizontal overflow',
    )
  await page.goto(root)
  await see('Desktop · No exact entry for api.openai.com')
  await page.getByLabel('Check a website', { exact: true }).fill('https://PRIVATE-marker.example/private?token=test')
  await click('Review this policy')
  const field = page.getByLabel('Website to review')
  assert.equal(await field.inputValue(), 'private-marker.example')
  assert.equal(page.url(), root + 'app/impact')
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify([history.state, localStorage, sessionStorage])),
    /private-marker|token=test/,
  )
  await field.fill('www.www.openai.com')
  await see('without repeated www prefixes')
  assert.equal(await byName('Review allow exception').count(), 0)
  await field.fill('api.openai.com')
  await see('Inherited block · openai.com')
  await click('Add check')
  await see('Must keep working · Conflict')
  assert.ok(await byName('Download policy').isDisabled())
  await screenshot('impact-desktop')
  await page.locator('.outcomes button').last().click()
  await see('No exact entry.')
  await see('Must keep working · Predicted match')
  await page.locator('.outcomes button').first().click()
  await click('Review allow exception')
  await click('Approve change')
  await see('Allowed by your exception for api.openai.com')
  await click('Undo edit')
  await see('Must keep working · Conflict')
  await click('Review allow exception')
  await click('Approve change')
  await see('Allowed by your exception for api.openai.com')
  await page.setViewportSize({ width: 390, height: 960 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await screenshot('impact-mobile')
  await page.setViewportSize({ width: 1400, height: 920 })
  await field.fill('https://private-marker.example/secret?token=test')
  await click('Add check')
  await page.locator('summary').filter({ hasText: 'Preview private report' }).click()
  const readDownload = async (name) => {
    const [download] = await Promise.all([page.waitForEvent('download'), click(name)])
    return JSON.parse(await readFile(await download.path(), 'utf8'))
  }
  const report = await readDownload('Download report')
  assert.equal(report.checks.length, 2)
  assert.doesNotMatch(JSON.stringify(report), /private-marker|openai|secret/)
  const file = await readDownload('Download policy')
  assert.deepEqual(file.settings.mustWork, ['api.openai.com', 'private-marker.example'])
  assert.doesNotMatch(JSON.stringify(file), /token=test|secret/)
  for (const width of [320, 390, 768, 880, 1152, 1400]) {
    await page.setViewportSize({ width, height: 890 })
    await page.evaluate(() => window.scrollTo(0, 0))
    await fit()
  }
  await link('Library').click()
  await page.getByLabel('Name this copy').fill('Personal setup')
  await click('Save')
  await see('Personal setup')
  await page.getByLabel('Name this copy').fill('Second copy')
  await click('Save')
  await see('Second copy')
  await byName('Review').first().click()
  await page.getByLabel('Compare this copy with').selectOption({ index: 1 })
  await see('Changes from Personal setup')
  assert.equal(await byName('Restore this policy').count(), 0)
  await link('Account').click()
  await click('Start guest session')
  await see('Guest · temporary session')
  await link('Library').click()
  await see('No saved policies yet')
  await page.getByLabel('Name this copy').fill('Temporary')
  await click('Save')
  await see('Temporary')
  await page.reload()
  await see('No saved policies yet')
  await link('Account').click()
  await click('Exit guest session')
  await see('Editing in this browser')
  await link('Library').click()
  await see('Personal setup')
  await byName('Review').first().click()
  await see('Review before restoring')
  await link('Account').click()
  await click('Sign out and clear this browser')
  await click('Clear local data')
  await page.waitForURL(root + 'app')
  await see('Current policy')
  await link('Library').click()
  await see('No saved policies yet')
  assert.equal(
    await page.evaluate(() => JSON.stringify(localStorage).includes('private-marker')),
    false,
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log(
    'Passed landing, target differences, exceptions, undo, report privacy, backup transfer, guest isolation, clearing and six viewport sizes.',
  )
} finally {
  await browser.close()
  await server.close()
}
