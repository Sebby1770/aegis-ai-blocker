import { strict as assert } from 'node:assert'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { preview } from 'vite'
import { readWeekFile } from '../extension/week-file.js'
import pack from '../extension/rules/pack.json' with { type: 'json' }

const engine = process.argv[2] ?? 'chromium'
const engines = new Map([
  ['chromium', chromium],
  ['firefox', firefox],
  ['webkit', webkit],
])
assert.ok(engines.has(engine), 'Expected chromium, firefox or webkit')
const screenshots = engine === 'chromium' ? 'output/proof' : 'output/' + engine + '-shots'
const server = await preview({
  preview: { host: '127.0.0.1', port: 0, open: false },
})
const root = server.resolvedUrls.local[0]
const file = pathToFileURL(resolve('output/proof/Aegis-Planner.html')).href
const browser = await engines.get(engine).launch()
await mkdir(screenshots, { recursive: true })
try {
  for (const portable of [false, true]) {
    const page = await browser.newPage({
      // WebKit blocks the local file itself in emulated offline mode.
      // Intercept every HTTP(S) request below for all three engines.
      offline: portable && engine !== 'webkit',
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
      viewport: { width: 1440, height: 990 },
    })
    page.setDefaultTimeout(16000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text().slice(0, 200))
    })
    await page.route(/^https?:/i, (route) => {
      const r = route.request()
      if (
        portable ||
        !r.url().startsWith(root) ||
        /private-marker|secretpath/.test(r.url() + r.postData())
      ) {
        errors.push(r.url())
        return route.abort()
      }
      return route.continue()
    })
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const click = (name) => btn(name).click()
    const expectText = (text) => page.getByText(text, { exact: true }).first().waitFor()
    const shot = (name) =>
      page.screenshot({
        path: screenshots + '/' + name + '.png',
        animations: 'disabled',
        fullPage: true,
      })
    const sizes = async (stage) => {
      for (const width of [320, 375, 390, 540, 715, 800, 850, 851, 925, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: 990 })
        const issues = await page.evaluate(() => {
          const bad = []
          if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('document')
          for (const el of document.querySelectorAll(
            '.wk,.wk *,.portable-nav,.qf-trigger,.qf-menu,.nav-item,.qf,.qf *',
          )) {
            if (!el.offsetWidth || !el.offsetHeight) continue
            const r = el.getBoundingClientRect()
            // Inline text has no client box. Firefox still reports its scroll width.
            // Check its position and the containing box for overflow.
            const box = getComputedStyle(el).display !== 'inline'
            if (
              r.right > innerWidth + 1 ||
              r.left < -1 ||
              (box &&
                el.scrollWidth > el.clientWidth + 2 &&
                !['INPUT', 'SELECT'].includes(el.tagName))
            )
              bad.push([el.tagName, el.className, el.clientWidth, el.scrollWidth])
          }
          return bad.slice(0, 4)
        })
        assert.deepEqual(issues, [], stage + ' at ' + width + ' ' + JSON.stringify(issues))
        if (width === 390 && stage === 'overview' && !portable) await shot('week-phone')
      }
    }
    if (!portable) {
      await page.goto(root)
      const demo = page.locator('.home-day')
      await demo.getByRole('button', { name: 'Monday' }).click()
      const cursor = page.locator('.home-verdicts div').filter({ hasText: 'Cursor' })
      assert.match(await cursor.innerText(), /Allowed/)
      await demo.getByRole('button', { name: 'Saturday' }).click()
      assert.match(await cursor.innerText(), /Blocked/)
      await demo.screenshot({ path: screenshots + '/weekly-example.png' })
      await page.setViewportSize({ width: 320, height: 864 })
      assert.equal(await demo.evaluate((el) => el.scrollWidth <= el.clientWidth + 2), true)
      await page.getByRole('link', { name: 'Plan your week' }).click()
    } else await page.goto(file + '#week')
    await page.getByRole('heading', { name: 'Week planner' }).waitFor()
    await sizes('overview')
    if (!portable) await shot('week-planner')
    await page
      .getByLabel('Site to preview')
      .fill('https://private-marker.example/secretpath?key=abc')
    await click('Edit window 1 · Focus')
    await page.getByLabel('End time', { exact: true }).fill('14:01')
    await page.getByRole('alert').filter({ hasText: 'overlap' }).waitFor()
    assert.ok(await btn('Save window').isDisabled())
    await sizes('overlap')
    await page.getByLabel('End time', { exact: true }).fill('12:30')
    await click('Save window')
    await page.getByText('54h 30m').first().waitFor()
    await click('Undo week edit')
    await click('Redo week edit')
    if (!portable) {
      await page.getByRole('link', { name: /Explore the catalog/ }).click()
      await page.waitForURL('**/catalog')
      await page.goBack()
    } else {
      await click('Device center')
      await click('Week')
    }
    await page.getByText('54h 30m').first().waitFor()
    await click('Choose a week template')
    await click('Evenings')
    await click('Use this week')
    await page.getByLabel('Exact time').fill('22:00')
    await expectText('Strict no-AI · until 07:00 next day')
    await click('Undo week edit')
    await click('Add window')
    await click('Add to week')
    await click('Undo week edit')
    await page
      .getByLabel('Site to preview')
      .fill('https://private-marker.example/secretpath?key=test')
    await click('Export week')
    await sizes('export')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      click('Download week file'),
    ])
    const raw = await readFile(await download.path(), 'utf8')
    assert.equal(download.suggestedFilename(), 'aegis-week.json')
    assert.doesNotMatch(raw, /private-marker|secretpath|allowDomains|mustWork|settings/)
    assert.equal(readWeekFile(raw, pack).windows[0].end, '12:30')
    await click('Done')
    const upload = (body) =>
      page.getByLabel('Week file', { exact: true }).setInputFiles({
        name: 'aegis-week.json',
        mimeType: 'application/json',
        buffer: Buffer.from(body),
      })
    await upload('bad format')
    await page.getByRole('alert').filter({ hasText: 'JSON file' }).waitFor()
    await upload(raw)
    await click('Cancel')
    await upload(raw)
    await click('Use this week')
    await expectText('Imported week')
    assert.doesNotMatch(
      await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state])),
      /private-marker|secretpath|12:30/,
    )
    if (portable) {
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0)
      page.once('dialog', (d) => d.accept())
      await click('Reset planner')
      await click('Week')
      await expectText('Work week')
      assert.ok(await btn('Undo week edit').isDisabled())
    } else {
      await page.setViewportSize({ width: 320, height: 880 })
      await click('Navigation menu')
      await page.getByRole('link', { name: 'Library', exact: true }).waitFor()
      assert.equal(
        await page
          .locator('.nav-item')
          .evaluateAll((items) =>
            items.every((e) => e.getBoundingClientRect().right <= innerWidth),
          ),
        true,
      )
      await click('Navigation menu')
      await page.keyboard.press('Control+k')
      const find = page.getByRole('combobox', {
        name: 'Search tools and sites',
      })
      await find.fill('schedule')
      await page.getByRole('option', { name: /Week Schedule/i }).waitFor()
      await sizes('search')
      await find.fill('https://private-marker.example/secretpath')
      await find.press('Enter')
      assert.equal(
        await page.getByLabel('Website to review').inputValue(),
        'private-marker.example',
      )
      assert.equal(page.url(), root + 'app/impact')
      await page.locator('.qf').waitFor({ state: 'hidden' })
      assert.doesNotMatch(
        await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state])),
        /private-marker|secretpath/,
      )
      await click('Find a tool or site')
      await find.fill('overview')
      await find.press('Enter')
      await expectText('Current policy')
      await page.locator('.qf').waitFor({ state: 'hidden' })
      await shot('overview')
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log(
    engine +
      ' week transfer passed web and offline checks at twelve widths, including conflicts, overnight times, privacy, keyboard navigation and undo across tools.',
  )
} finally {
  await browser.close()
  await server.close()
}
