// Round-trip an actual dashboard policy and extension readback without contacting any providers.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

const ext = resolve('extension')
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const root = server.resolvedUrls.local[0]
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  acceptDownloads: true,
  viewport: { width: 1400, height: 920 },
  reducedMotion: 'reduce',
  args: [
    '--disable-extensions-except=' + ext,
    '--load-extension=' + ext,
    '--disable-background-networking',
  ],
})
try {
  await mkdir('output/proof', { recursive: true })
  const worker =
    context.serviceWorkers().find((w) => w.url().startsWith('chrome-extension:')) ??
    (await context.waitForEvent('serviceworker', { timeout: 12000 }))
  const page = await context.newPage()
  const errors = []
  context.setDefaultTimeout(7500)
  context.on('weberror', (e) => errors.push(e.error().message))
  context.on('request', (req) => {
    if (
      (req.url().startsWith('http') && !req.url().startsWith(root)) ||
      /private-marker|token=test/.test(req.url() + (req.postData() ?? ''))
    )
      errors.push(req.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const see = (text) => page.getByText(text, { exact: false }).first().waitFor()
  const snapshot = (name) =>
    page.screenshot({ path: 'output/proof/' + name + '.png', fullPage: true })
  async function size(width) {
    await page.setViewportSize({ width, height: 920 })
    await page.evaluate(() => document.fonts.ready)
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [
            ...document.querySelectorAll(
              '.guide-card, .guide-aside, .guide-receipt, .guide-steps, .overview-heading',
            ),
          ]
            .filter((el) => el.offsetWidth)
            .every((el) => el.getBoundingClientRect().right <= innerWidth + 1),
      ),
      true,
      'Overflow at ' + width,
    )
  }
  const stored = async () => {
    await page.locator('[data-draft-status="saved"]').waitFor()
    return page.evaluate(() => localStorage.getItem('aegis.rules.v2'))
  }
  const upload = async (value) =>
    page.getByLabel('Local receipt file').setInputFiles({
      name: 'receipt.json',
      mimeType: 'application/json',
      buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)),
    })
  const download = async (from, action) => {
    const [file] = await Promise.all([from.waitForEvent('download'), action()])
    return readFile(await file.path(), 'utf8')
  }
  await page.goto(root + 'catalog')
  await page.getByLabel('Breakage risk').selectOption('high')
  assert.ok((await page.locator('.catalog-card').count()) > 0)
  assert.equal(await page.locator('.catalog-card .risk-low, .catalog-card .risk-medium').count(), 0)
  await page.getByLabel('Breakage risk').selectOption('all')
  await page.getByLabel('Strict mode only').check()
  assert.ok((await page.locator('.strict-badge').count()) > 0)
  assert.equal(
    await page.locator('.catalog-card').count(),
    await page.locator('.catalog-card .strict-badge').count(),
  )
  await page.getByLabel('Search services or domains').fill('no-match.example')
  await see('No services match')
  await click('Clear filters')
  await size(390)
  await size(1400)
  await page.goto(root + 'app/blocklists')
  await page.getByText('Check a downloaded file').click()
  const fileInput = page.getByLabel('Downloaded rules file')
  const fixture = await readFile('rules/generated/adguard.txt')
  await fileInput.setInputFiles({ name: 'adguard.txt', mimeType: 'text/plain', buffer: fixture })
  await see('The file matches this draft.')
  await fileInput.setInputFiles({
    name: 'adguard.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(fixture.toString().replace('Aegis', 'Oegis')),
  })
  await see('The file differs from this draft.')
  await size(320)
  await click('Hosts file')
  assert.equal(await page.locator('.check-export [role="status"]').count(), 0)
  await click('AdGuard/uBlock DNS')
  assert.equal(JSON.parse(await stored()).exportFormat, 'adguard')
  await size(1400)
  await page.goto(root + 'app/setup')
  await see('Where do you want')
  const original = await stored()
  for (const width of [320, 390, 768, 851, 1024, 1400]) await size(width)
  await page.getByLabel('Start with a policy').selectOption('focus')
  await snapshot('setup-start')
  await click('Continue')
  await click('Add developer example')
  const work = page.getByRole('textbox', { name: /Keep working/ })
  await work.fill('https://api.openai.com/secret?token=test\ninvalid')
  await click('Review policy')
  await see('line 2')
  await work.fill('chatgpt.com')
  await click('Review policy')
  await see('has opposing checks')
  await work.fill('https://api.openai.com/secret?token=test\nprivate-marker.example')
  await click('Review policy')
  await see('Review conflicts')
  assert.ok(await button('Save draft and continue').isDisabled())
  await click('Preview fixes')
  await see('3 of 3 checks')
  assert.equal(await stored(), original)
  await size(320)
  await size(390)
  await snapshot('setup-mobile')
  await size(1400)
  await snapshot('setup-review')
  await click('Approve changes and save')
  const policy = await download(page, () => click('Download policy'))
  assert.deepEqual(JSON.parse(policy).settings.allowDomains, ['api.openai.com'])
  assert.deepEqual(JSON.parse(policy).settings.mustWork, [
    'api.openai.com',
    'private-marker.example',
  ])
  assert.doesNotMatch(policy + (await stored()), /secret|token=test/)
  const popup = await context.newPage()
  await popup.goto('chrome-extension://' + new URL(worker.url()).host + '/popup.html')
  await popup.locator('#status').filter({ hasText: 'Browser protection active' }).waitFor()
  await popup.locator('details:has(#policy-file) summary').click()
  await popup.setInputFiles('#policy-file', {
    name: 'policy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(policy),
  })
  await popup.locator('#apply-import').click()
  await popup.locator('#verification').filter({ hasText: 'Revision 2' }).waitFor()
  const raw = await download(popup, () => popup.locator('#save-proof').click())
  assert.doesNotMatch(raw, /api.openai|private-marker|secret/)
  await popup.close()
  await page.bringToFront()
  const receipt = JSON.parse(raw)
  await upload(raw)
  await see('Rules matched at readback')
  await page.evaluate(() => scrollTo(0, 0))
  await snapshot('setup-receipt')
  await page.getByText('Compare fingerprints').click()
  for (const width of [320, 390, 768, 1024, 1400]) await size(width)
  await upload({ ...receipt, digest: '0'.repeat(64) })
  await see('Different rules.')
  await upload({ ...receipt, checkedAt: new Date(Date.now() - 610000).toISOString() })
  await see('at least ten minutes')
  await upload({ ...receipt, checkedAt: new Date(Date.now() + 60000).toISOString() })
  await see('dated in the future')
  await upload(' '.repeat(4097))
  await see('up to 4 KB')
  await upload(policy)
  await see('Choose a local Aegis receipt')
  // Hold the writer lock to reproduce a slow save. Undo should remain
  // responsive without reporting success before storage actually changes.
  await page.evaluate(() => new Promise((held) => {
    void navigator.locks.request('aegis.rules.v2', () => new Promise((release) => {
      window.releaseDraft = release
      held()
    }))
  }))
  await click('Undo draft save')
  await page.locator('[data-draft-status="saving"]').waitFor()
  assert.notEqual(await page.evaluate(() => localStorage.getItem('aegis.rules.v2')), original)
  await page.evaluate(() => window.releaseDraft())
  assert.equal(await stored(), original)
  await page.getByRole('link', { name: 'Overview', exact: true }).last().click()
  await see('Check installed rules')
  await page.getByText('Check installed rules').click()
  await upload(raw)
  await see('Different rules.')
  await page.getByLabel('Receipt from').selectOption('desktop')
  assert.equal(await page.locator('.guide-result').count(), 0)
  await upload(raw)
  await see('different app')
  await size(320)
  await size(1400)
  await page.getByRole('link', { name: 'Guided setup', exact: true }).first().click()
  await page.getByRole('button', { name: /Desktop Mac/ }).click()
  await page.getByLabel('Start with a policy').selectOption('focus')
  await click('Continue')
  await click('Add developer example')
  await click('Review policy')
  await see('2 of 2 checks')
  await click('Save draft and continue')
  await see('Recovery')
  const desktop = JSON.parse(await download(page, () => click('Download policy')))
  assert.deepEqual(desktop.settings.allowDomains, [])
  assert.deepEqual(errors, [])
  console.log(
    'Guided setup passed. Reviewed draft, Chromium import and readback, mismatches, private handling, undo, desktop transfer and responsive layouts.',
  )
} finally {
  await context.close()
  await server.close()
}
