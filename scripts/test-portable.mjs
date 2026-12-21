import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
const browser = await chromium.launch()
try {
  const entry = pathToFileURL(resolve('output/proof/Aegis-Planner.html')).href
  const ctx = await browser.newContext({
    offline: true,
    reducedMotion: 'reduce',
    viewport: { width: 1360, height: 900 },
  })
  const page = await ctx.newPage()
  const errors = [],
    requests = []
  page.setDefaultTimeout(6000)
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error('Blocked by the offline policy', event.effectiveDirective, event.blockedURI)
    })
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text().slice(0, 250))
      errors.push(m.text().slice(0, 200))
    }
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().split('#')[0] !== entry) requests.push(r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const input = page.getByRole('banner').locator('input[type=file]')
  const fit = async () => {
    for (const width of [320, 390, 720, 1360]) {
      await page.setViewportSize({ width, height: 900 })
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Overflow at ' + width,
      )
    }
  }
  await page.goto(entry)
  await button('Software development').click()
  await fit()
  await page.screenshot({ path: 'output/proof/planner-offline.png', fullPage: true })
  await button('Compare policies').click()
  await button('Approve and save draft').waitFor()
  await fit()
  await button('Approve and save draft').click()
  await page.getByText('Focus ready in this tab').waitFor()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button('Download policy').click(),
  ])
  const buffer = await readFile(await download.path())
  assert.deepEqual(JSON.parse(buffer).settings.mustWork, ['api.openai.com', 'cursor.com'])
  await page.reload()
  assert.equal(await page.getByText(/Existing site checks/).count(), 0)
  const attach = (bytes) =>
    input.setInputFiles({ name: 'aegis-policy.json', mimeType: 'application/json', buffer: bytes })
  await attach(Buffer.from('bad'))
  await page.getByRole('alert').waitFor()
  await attach(buffer)
  await button('Cancel').click()
  assert.equal(await page.getByText(/Existing site checks/).count(), 0)
  await attach(buffer)
  await button('Use this policy').click()
  await page.getByText('Existing site checks (4)').click()
  await button('Remove cursor.com').click()
  await page.getByText('Existing site checks (3)').waitFor()
  await button('Undo edit').click()
  await page.getByText('Existing site checks (4)').waitFor()
  await button('Compare policies').click()
  await page.getByText('4 of 4 sites match both').waitFor()
  await button('Device center').click()
  await page.getByText('Ready to transfer to browser and desktop.', { exact: false }).waitFor()
  await button('Compare policies').click()
  await page
    .getByLabel('Policy to compare')
    .setInputFiles({ name: 'again.json', mimeType: 'application/json', buffer })
  await page.getByText('This file would leave your settings unchanged.').waitFor()
  await fit()
  await button('Planner').click()
  page.once('dialog', (d) => d.accept())
  await button('Reset planner').click()
  await button('Software development').waitFor()
  assert.equal(await page.getByText(/Existing site checks/).count(), 0)
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0)
  await page.goto('about:blank')
  await page.goto(entry + '#compare')
  await page.locator('.dc-examples button').filter({ hasText: 'Software development' }).click()
  await page.getByText('Sample · Software development').waitFor()
  await fit()
  await page.screenshot({ path: 'output/proof/compare-offline.png', fullPage: true })
  await button('Approve replacement').click()
  await button('Set up & verify').click()
  await page.getByRole('heading', { name: 'Focus', level: 2, exact: true }).waitFor()
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0)
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  console.log(
    'The standalone planner passed file opening, private export and import, responsive layout, undo and reset offline with no external requests or stored data.',
  )
} finally {
  await browser.close()
}
