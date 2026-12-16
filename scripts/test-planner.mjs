import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const root = server.resolvedUrls.local[0]
const browser = await chromium.launch()
await mkdir('output/proof', { recursive: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 980 },
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  const errors = [],
    unexpected = []
  page.on('pageerror', (e) => errors.push(e.message))
  await context.route('**/*', (route) => {
    const r = route.request()
    if (!r.url().startsWith(root) || /private-marker|openai\.com/.test(r.url() + r.postData())) {
      unexpected.push(r.url())
      return route.abort()
    }
    return route.continue()
  })
  await page.addInitScript(() => {
    Object.defineProperties(navigator, {
      canShare: { value: ({ files }) => files?.[0]?.name === 'aegis-policy.json' },
      share: {
        value: async ({ files }) => {
          if (!window.didCancel) {
            window.didCancel = true
            throw new DOMException('Cancel', 'AbortError')
          }
          window.shared = await files[0].text()
        },
      },
    })
  })
  const action = (name) => page.getByRole('button', { name, exact: true })
  const work = page.getByRole('textbox', { name: /Keep working/ })
  const block = page.getByRole('textbox', { name: /Keep blocked/ })
  const submit = () => action('Compare policies').click()
  const approve = action('Approve and save draft')
  const shot = (name) => page.screenshot({ path: 'output/proof/' + name + '.png', fullPage: true })
  async function responsive(stage) {
    for (const width of [320, 390, 715, 768, 851, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 980 })
      const overflow = await page.evaluate(() => {
        const w = document.documentElement.clientWidth
        return Array.from(document.querySelectorAll('.planner, .planner *, .overview-heading'))
          .filter((el) => el.getBoundingClientRect().right > w + 1)
          .map((el) => el.tagName + '.' + el.className)
          .slice(0, 6)
      })
      assert.deepEqual(overflow, [], stage + ' overflows ' + width + ': ' + overflow)
      if (stage === 'results' && width === 390) await shot('planner-mobile')
    }
  }
  const download = async (name) => {
    const [file] = await Promise.all([page.waitForEvent('download'), action(name).click()])
    return readFile(await file.path(), 'utf8')
  }
  await page.goto(root + 'app/planner')
  await work.waitFor()
  await page.evaluate(() => document.fonts.ready)
  await responsive('intro')
  await shot('planner-intro')
  await submit()
  await page.getByText(/Add at least one site/).waitFor()
  await work.fill('https://private-marker.example/path?secret=1')
  await block.fill('private-marker.example')
  await submit()
  await page.getByText(/has opposing checks/).waitFor()
  await work.fill('openai.com')
  await block.fill('api.openai.com')
  await submit()
  await page.getByText('Needs a manual decision').waitFor()
  assert.ok(await approve.isDisabled())
  await page.getByLabel('Only show conflicting sites').check()
  await action('Edit sites').click()
  await action('Clear entries').click()
  await work.fill('https://private-marker.example/a?secret=1')
  await block.fill('a'.repeat(60) + '.' + 'z'.repeat(52) + '.example')
  await submit()
  await approve.waitFor()
  await responsive('long hostname')
  await action('Edit sites').click()
  await action('Clear entries').click()
  await action('Software development').click()
  await submit()
  await page.getByText('4 of 4 sites match both').waitFor()
  const top = page.locator('.plan-options button[aria-pressed=true] strong')
  assert.equal(await top.innerText(), 'Focus')
  await responsive('results')
  await shot('planner')
  await page.getByLabel('Prioritize').selectOption('coverage')
  assert.equal(await top.innerText(), 'Strict no-AI')
  await page.locator('.plan-coverage summary').click()
  await page.locator('.plan-diffs summary').first().click()
  await page.locator('.plan-rows summary').first().click()
  await responsive('expanded')
  const report = await download('Download report without site names')
  assert.equal(JSON.parse(report).candidates[0].ready, true)
  assert.doesNotMatch(report, /openai|cursor|claude|chatgpt|mustWork|mustBlock|Domains/)
  await page.getByLabel('Prioritize').selectOption('exceptions')
  assert.equal(await top.innerText(), 'Focus')
  await action('Edit sites').click()
  await work.fill('https://api.openai.com/path?secret=1\ncursor.com')
  const other = await context.newPage()
  other.setDefaultTimeout(7000)
  await other.goto(root + 'app/planner')
  await other.getByRole('button', { name: 'Research' }).click()
  await other.getByRole('button', { name: 'Compare policies' }).click()
  await context.setOffline(true)
  await submit()
  await approve.click()
  await page.getByText('Focus saved to this workspace').waitFor()
  await responsive('transfer')
  // The older page can still work locally, but cannot overwrite a new draft.
  await other.getByText('Another tab changed the saved draft.').waitFor()
  await other.getByRole('button', { name: 'Approve and save draft' }).click()
  await other.getByText(/ready in this tab/).waitFor()
  const stored = await other.evaluate(() => JSON.parse(localStorage.getItem('aegis.rules.v2')))
  assert.deepEqual(stored.mustWork, ['api.openai.com', 'cursor.com'])
  other.once('dialog', (dialog) => dialog.dismiss())
  await other.getByRole('button', { name: 'Reload saved draft' }).click()
  await other.getByText(/ready in this tab/).waitFor()
  await other.close()
  const raw = await download('Download policy')
  const { settings } = JSON.parse(raw)
  assert.deepEqual(settings.allowDomains, ['api.openai.com'])
  assert.deepEqual(settings.mustWork, ['api.openai.com', 'cursor.com'])
  assert.doesNotMatch(raw, /secret|path|private-marker/)
  await action('Share file').click()
  await page.getByText('Sharing cancelled.').waitFor()
  await action('Share file').click()
  await page.getByText(/Sharing finished/).waitFor()
  assert.deepEqual(JSON.parse(await page.evaluate(() => window.shared)).settings, settings)
  await action('Undo edit').click()
  await page.getByText(/Your draft changed/).waitFor()
  assert.equal(await action('Download policy').count(), 0)
  await submit()
  await action('Redo edit').click()
  await page.getByText(/Your draft changed/).waitFor()
  assert.equal(await approve.count(), 0)
  await context.setOffline(false)
  const restricted = await context.newPage()
  await restricted.addInitScript(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'aegis.rules.v2') throw new DOMException('Full', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  await restricted.goto(root + 'app/planner')
  await restricted.getByRole('button', { name: 'Research' }).click()
  await restricted.getByRole('button', { name: 'Compare policies' }).click()
  await restricted.getByRole('button', { name: 'Approve and save draft' }).click()
  await restricted.getByText('Browser storage is unavailable.').waitFor({ timeout: 6000 })
  await restricted.close()
  assert.deepEqual(errors, [])
  assert.deepEqual(unexpected, [])
  console.log(
    'Planner checks passed across eight widths, including offline approval, report privacy, file sharing and stale selections.',
  )
} finally {
  await browser.close()
  await server.close()
}
