// The same file makes a round trip in the web and portable builds.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'
import { preview } from 'vite'
import pack from '../extension/rules/pack.json' with { type: 'json' }
import { readSpaceFile } from '../extension/space-file.js'
const engine = process.argv[2] ?? 'chromium'
const runner = [chromium, firefox, webkit].find((b) => b.name() === engine)
assert.ok(runner)
const browser = await runner.launch()
const server = await preview({ preview: { port: 0, host: '127.0.0.1', open: false } })
const root = server.resolvedUrls.local[0]
const file = pathToFileURL(resolve('output/proof/Aegis-Planner.html')).href
await mkdir('output/proof', { recursive: true })
let raw
try {
  for (const offline of [false, true]) {
    const page = await browser.newPage({
      offline: offline && engine !== 'webkit',
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
      viewport: { width: 1440, height: 1024 },
    })
    page.setDefaultTimeout(14000)
    const errors = []
    page.on('pageerror', (e) => errors.push('page: ' + e.message + ' ' + e.stack?.slice(0, 245)))
    page.on('console', (m) => {
      if (m.type() === 'error')
        errors.push(
          'console: ' + m.text().slice(0, 150) + ' ' + JSON.stringify(m.location()).slice(0, 120),
        )
    })
    await page.route(/^https?:/i, (r) => {
      const url = r.request().url()
      if (
        offline ||
        !url.startsWith(root) ||
        /secretpath|private-marker/.test(url + r.request().postData())
      ) {
        errors.push(url)
        return r.abort()
      }
      return r.continue()
    })
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const click = (name) => btn(name).click()
    const see = (text) => page.getByText(text, { exact: true }).first().waitFor()
    const dialog = page.getByRole('dialog')
    const upload = (text) =>
      page
        .getByLabel('Space file', { exact: true })
        .setInputFiles({
          name: 'aegis-space.json',
          mimeType: 'application/json',
          buffer: Buffer.from(text),
        })
    const shot = async (name) => {
      if (engine === 'chromium')
        await page.screenshot({
          path: 'output/proof/' + name + '.png',
          fullPage: true,
          animations: 'disabled',
        })
    }
    const sizes = async (stage) => {
      for (const width of [320, 375, 390, 520, 689, 700, 800, 850, 851, 1024, 1190, 1440]) {
        await page.setViewportSize({ width, height: 960 })
        const issues = await page.evaluate(() => {
          const bad = []
          if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('document')
          for (const el of document.querySelectorAll('.sp,.sp *,.portable-nav')) {
            const rect = el.getBoundingClientRect()
            if (!rect.width || !rect.height) continue
            if (
              rect.right > innerWidth + 1 ||
              rect.left < -1 ||
              (el.clientWidth > 0 &&
                el.scrollWidth > el.clientWidth + 2 &&
                !['INPUT', 'SELECT'].includes(el.tagName))
            )
              bad.push([
                el.tagName,
                el.className?.baseVal ?? el.className,
                el.clientWidth,
                el.scrollWidth,
              ])
          }
          return bad.slice(0, 5)
        })
        assert.deepEqual(
          issues,
          [],
          stage + ' ' + engine + ' ' + width + ' ' + JSON.stringify(issues),
        )
        if (width === 390 && !offline && stage === 'starter') await shot('spaces-phone')
      }
    }
    await page.goto(offline ? file + '#spaces' : root + 'app/spaces')
    await see('30h more')
    await see('76h')
    await sizes('starter')
    await shot(offline ? 'spaces-offline' : 'spaces')
    await page.getByRole('button', { name: /affected catalog domains/ }).click()
    await page.getByLabel('Filter changed sites').fill('cursor.com')
    await sizes('catalog')
    await dialog
      .getByRole('button', { name: /^cursor\.com/ })
      .first()
      .click()
    assert.equal(await page.getByLabel('Website to compare').inputValue(), 'cursor.com')
    await page.getByLabel('Website to compare').fill('https://private-marker.example/secretpath')
    await see('No change')
    await click('Study')
    await click('After hours')
    await click('Studio')
    await click('Review switch')
    await sizes('review')
    if (!offline) await shot('spaces-review')
    await click('Cancel')
    await click('Review switch')
    await click('Switch draft')
    await see('Switched to Studio. Installed rules are unchanged.')
    await click('Undo switch')
    await see('Previous draft and week restored.')
    await click('Studio')
    assert.equal(await page.getByLabel('Website to compare').inputValue(), 'private-marker.example')
    await click('cursor.com')
    await see('30h more')
    if (!offline) {
      await click('Download space')
      await sizes('download')
      const [d] = await Promise.all([page.waitForEvent('download'), click('Download file')])
      assert.equal(d.suggestedFilename(), 'aegis-space.json')
      raw = await readFile(await d.path(), 'utf8')
      assert.equal(readSpaceFile(raw, pack).week.windows.length, 4)
      assert.doesNotMatch(raw, /secretpath|private-marker|mustWork|mustBlock|session/)
      if (engine === 'chromium') await writeFile('output/proof/Aegis-Studio.json', raw)
      await click('Done')
    }
    await upload(raw)
    await see('Previewing Studio. Your draft has not changed.')
    await upload('invalid')
    await page.getByRole('alert').filter({ hasText: 'JSON' }).waitFor()
    assert.equal(await btn('Review switch').count(), 0)
    await upload(raw)
    await click('Saved spaces')
    await click('Save Studio here')
    await page.getByLabel('Space name').fill('My workspace')
    await click('Confirm save')
    await see('My workspace')
    await sizes('saved')
    await click('Preview')
    await see('Previewing My workspace. Your draft has not changed.')
    await click('Review switch')
    await click('Switch draft')
    await click('Edit week')
    await page.locator('.wk-board h2').filter({ hasText: '127h' }).waitFor()
    await see('My workspace')
    if (offline) await click('Spaces')
    else {
      await page.reload()
      // Wait for the route to finish loading before leaving the reloaded page.
      await see('Work week')
      await page.getByRole('link', { name: 'Spaces', exact: true }).click()
    }
    await click('Saved spaces')
    await click('Delete My workspace')
    await click('Confirm deletion')
    await see('No saved spaces here yet.')
    await click('Close dialog')
    const state = await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage, history.state]),
    )
    assert.doesNotMatch(state, /secretpath|private-marker|My workspace/)
    if (offline)
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0)
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log(
    engine +
      ' passed spaces, catalog changes, file round-trip, draft undo, browser and temporary libraries at 12 widths.',
  )
} finally {
  await browser.close()
  await server.close()
}
