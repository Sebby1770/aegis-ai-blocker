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
  const context = await browser.newContext({
    viewport: { width: 1400, height: 920 },
    reducedMotion: 'reduce',
  })
  context.setDefaultTimeout(6500)
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await context.route('**/*', (route) => {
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
  const noHistory = async (tab = page) => {
    assert.equal(await tab.getByRole('button', { name: 'Undo edit', exact: true }).count(), 0)
    assert.equal(await tab.getByRole('button', { name: 'Redo edit', exact: true }).count(), 0)
  }
  const link = (name) => page.getByRole('link', { name, exact: true })
  const click = (name) => byName(name).click()
  const see = async (text) => page.getByText(text, { exact: false }).first().waitFor()
  const screenshot = (name) => page.screenshot({ path: 'output/proof/' + name + '.png' })
  const fit = async () =>
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= window.innerWidth &&
          [
            ...document.querySelectorAll('.review-card,.impact-band,.nav-list,.workspace,.draft-history'),
          ].every((el) => el.getBoundingClientRect().right <= window.innerWidth + 1),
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
  await byName('Approve change').waitFor()
  assert.ok(await byName('Redo edit').isDisabled())
  await byName('Undo edit').press('Enter')
  await see('Add a requirement to catch conflicts')
  assert.equal(await byName('Approve change').count(), 0)
  await byName('Redo edit').press('Space')
  await see('Must keep working · Conflict')
  assert.equal(await byName('Approve change').count(), 0)
  await click('Review allow exception')
  await click('Approve change')
  await see('Allowed by your exception for api.openai.com')
  await click('Undo edit')
  await see('Must keep working · Conflict')
  await click('Redo edit')
  await see('Allowed by your exception for api.openai.com')
  await link('Library').click()
  await see('No saved policies yet')
  await click('Undo edit')
  await link('Setup').click()
  await page.getByRole('heading', { name: 'Guided setup', exact: true }).waitFor()
  await noHistory()
  await link('Impact').click()
  await see('Must keep working · Conflict')
  assert.ok(await byName('Redo edit').isEnabled())
  await click('Review allow exception')
  await click('Approve change')
  await see('Allowed by your exception for api.openai.com')
  assert.ok(await byName('Redo edit').isDisabled())
  await page.setViewportSize({ width: 390, height: 960 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.toast')).opacity === '0')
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
  // An undone private address is still reachable via Redo in this tab only.
  await click('Undo edit')
  assert.ok(await byName('Redo edit').isEnabled())
  const withoutMarker = await readDownload('Download policy')
  assert.doesNotMatch(JSON.stringify(withoutMarker), /private-marker|canUndo|canRedo|past|future/)
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify([history.state, localStorage, sessionStorage])),
    /private-marker|canUndo|canRedo|past|future/,
  )
  const secondTab = await context.newPage()
  await secondTab.goto(root + 'app/impact')
  await secondTab.getByText('Must keep working · Predicted match').first().waitFor()
  await noHistory(secondTab)
  await secondTab.close()
  await click('Redo edit')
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
  await noHistory()
  await link('Impact').click()
  await click('Add check')
  await click('Undo edit')
  assert.ok(await byName('Undo edit').isDisabled())
  assert.ok(await byName('Redo edit').isEnabled())
  await link('Exports').click()
  await click('Reset to defaults')
  await click('Reset settings')
  await see('Default policy restored')
  await noHistory()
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
  await noHistory()
  await link('Library').click()
  await see('Personal setup')
  await byName('Review').first().click()
  await see('Review before restoring')
  await link('Account').click()
  await page.evaluate(()=>localStorage.setItem('aegis.spaces.v1','private-marker'))
  await click('Sign out and clear this browser')
  await click('Clear local data')
  await page.waitForURL(root + 'app')
  await see('Current policy')
  await noHistory()
  await link('Library').click()
  await see('No saved policies yet')
  assert.equal(
    await page.evaluate(() => JSON.stringify(localStorage).includes('private-marker')),
    false,
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log(
    'Passed landing, target differences, exceptions, cross-page undo/redo, tab isolation, report and backup privacy, guest reset, clearing and six viewport sizes.',
  )
} finally {
  await browser.close()
  await server.close()
}
