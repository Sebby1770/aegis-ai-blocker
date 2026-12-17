import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, preview } from 'vite'

const ssr = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
})
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const root = server.resolvedUrls.local[0]
const browser = await chromium.launch()
await mkdir('output/proof', { recursive: true })
try {
  const { defaultSettings, STORAGE_KEY } = await ssr.ssrLoadModule('/src/lib/rules-storage.ts')
  const { expectedReceipt } = await ssr.ssrLoadModule('/src/lib/receipt.ts')
  const { createPolicyBackup } = await ssr.ssrLoadModule('/src/lib/policy-backup.ts')
  const { presetDraft } = await ssr.ssrLoadModule('/src/lib/guided-setup.ts')
  const original = defaultSettings()
  const draft = {
    ...presetDraft(original, 'focus'),
    blockDomains: ['private-marker.example'],
    mustBlock: ['private-marker.example'],
  }
  const ext = { ...(await expectedReceipt(original, 'browser')), revision: 8, kind: 'change' }
  const desktop = {
    ...(await expectedReceipt(original, 'desktop')),
    target: 'desktop',
    kind: 'readback',
  }
  const page = await browser.newPage({
    viewport: { width: 1440, height: 980 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const req = route.request()
    if (
      !req.url().startsWith(root) ||
      /private-marker|secret-file/.test(req.url() + req.postData())
    ) {
      errors.push(req.url())
      return route.abort()
    }
    return route.continue()
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const label = (name) => page.getByText(name, { exact: true })
  const input = (name, data) => page.getByLabel(name, { exact: true }).setInputFiles(data)
  const file = (value, i = 0) => ({
    name: 'secret-file-' + i + '.json',
    mimeType: 'application/json',
    buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)),
  })
  const stored = () => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)
  const saved = async () => {
    await page.locator('[data-draft-status="saved"]').waitFor()
    return stored()
  }
  const shot = async (name) => {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({
      path: 'output/proof/' + name + '.png',
      fullPage: true,
      animations: 'disabled',
    })
  }
  async function responsive(stage) {
    for (const width of [320, 390, 715, 768, 851, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 980 })
      const overflow = await page.evaluate(() => {
        const w = document.documentElement.clientWidth
        return Array.from(document.querySelectorAll('.device-center,.device-center *, .nav-item'))
          .filter((el) => el.getBoundingClientRect().right > w + 1)
          .map((el) => el.className || el.tagName)
          .slice(0, 5)
      })
      assert.deepEqual(overflow, [], stage + ' overflows ' + width + 'px: ' + overflow)
      if (stage === 'receipts' && width === 390) await shot('devices-mobile')
    }
  }
  await page.goto(root + 'app/devices')
  await label('Choose or drop receipts').waitFor()
  const before = await saved()
  await responsive('empty')
  const timestamp = (seconds) => new Date(Date.now() + seconds * 1000).toISOString()
  const first = { ...ext, checkedAt: timestamp(-60) }
  await input(
    'Browser and desktop receipts',
    [
      first,
      first,
      { ...desktop, checkedAt: timestamp(-100) },
      { ...desktop, checkedAt: timestamp(-800) },
      { ...ext, checkedAt: timestamp(-180), digest: '4'.repeat(64), kind: 'pass', revision: 7 },
      { ...ext, checkedAt: timestamp(300) },
      'invalid-json',
    ].map(file),
  )
  await label('Rules matched').nth(1).waitFor()
  assert.equal(await label('Rules matched').count(), 2)
  await page.getByText(/5 added .*1 invalid .*1 already here/).waitFor()
  for (const name of ['Clock mismatch', 'Refresh needed', 'Rules differ'])
    await label(name).waitFor()
  await button('Remove receipt 1').click()
  await label('Clock mismatch').waitFor({ state: 'detached' })
  await responsive('receipts')
  await shot('devices')
  await page.locator('.dc-entry summary').first().click()
  await page.getByText(first.digest, { exact: true }).first().waitFor()
  await responsive('expanded')
  const [summary] = await Promise.all([
    page.waitForEvent('download'),
    button('Save summary').click(),
  ])
  const data = await readFile(await summary.path(), 'utf8')
  assert.ok(
    ![
      first.digest,
      desktop.digest,
      first.checkedAt,
      'secret-file',
      'revision',
      'private-marker',
    ].some((s) => data.includes(s)),
  )
  assert.equal(JSON.parse(data).apps.flatMap((a) => a.observations).length, 4)
  await button('Compare policies').click()
  await responsive('examples')
  for (const name of ['Software development', 'Research', 'Design']) {
    await page.locator('.dc-examples button').filter({ hasText: name }).click()
    await label('Sample · ' + name).waitFor()
    if (name === 'Software development') await shot('policy-comparison')
    await button('Close comparison').click()
    assert.equal(await saved(), before)
  }
  const open = (settings) => input('Policy to compare', file(createPolicyBackup(settings)))
  const approve = button('Approve replacement')
  await open({ ...draft, mustBlock: ['missing.example'] })
  await page.getByText('Browser extension needs review').waitFor()
  assert.ok(await approve.isDisabled())
  await open(draft)
  await label('Review preferences and exceptions').waitFor()
  await page.getByRole('rowheader', { name: 'private-marker.example', exact: true }).waitFor()
  assert.ok(await approve.isEnabled())
  await responsive('changes')
  await page.getByLabel('Search changes').fill('PRIVATE-marker')
  assert.equal(await page.getByRole('rowheader').count(), 2)
  await page.getByLabel('Filter changes').selectOption('risk')
  await label('No matching changes.').waitFor()
  await page.getByLabel('Filter changes').selectOption('allow')
  await label('No matching changes.').waitFor()
  await page.getByLabel('Filter changes').selectOption('block')
  assert.equal(await page.getByRole('rowheader').count(), 2)
  assert.equal(await saved(), before)
  // The draft can update in memory before the browser grants the writer lock.
  // Exercise both states explicitly, independent of runner speed.
  await page.evaluate(
    (key) =>
      new Promise((held) => {
        void navigator.locks.request(
          key,
          () =>
            new Promise((release) => {
              window.finishDeviceSave = release
              held()
            }),
        )
      }),
    STORAGE_KEY,
  )
  await approve.click()
  await label('Draft replaced. Installed rules are unchanged.').waitFor()
  await page.locator('[data-draft-status="saving"]').waitFor()
  assert.equal(await stored(), before)
  await page.evaluate(() => window.finishDeviceSave())
  assert.match(await saved(), /private-marker/)
  await button('Set up & verify').click()
  await label('Rules differ').nth(3).waitFor()
  await button('Compare policies').click()
  await open(original)
  await approve.waitFor()
  await button('Undo edit').click()
  await button('Refresh comparison').click()
  assert.equal(await saved(), before)
  await label('This file would leave your settings unchanged.').waitFor()
  assert.ok(await approve.isDisabled())
  await button('Set up & verify').click()
  await label('Rules matched').nth(1).waitFor()
  await button('Clear all').click()
  assert.equal(await page.locator('.dc-entry').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Verified receipt comparisons, summary privacy, approval, filtering, conflict prevention, stale review and undo at eight widths.',
  )
} finally {
  await browser.close()
  await server.close()
  await ssr.close()
}
