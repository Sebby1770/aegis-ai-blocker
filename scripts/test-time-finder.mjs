// The installed web build and the single offline HTML page use the same
// forecast. Freeze the device clock so the calendar and chart are reproducible.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { preview } from 'vite'

const engine = process.argv[2] ?? 'chromium'
const runner = [chromium, firefox, webkit].find(e => e.name() === engine)
assert.ok(runner)
const server = await preview({ preview: { port: 0, host: '127.0.0.1', open: false } })
const browser = await runner.launch()
const root = server.resolvedUrls.local[0]
const local = pathToFileURL(resolve('output/proof/Aegis-Planner.html')).href
await mkdir('output/proof', { recursive: true })

try {
  for (const offline of [false, true]) {
    const page = await browser.newPage({
      timezoneId: 'Australia/Melbourne', locale: 'en-AU', serviceWorkers: 'block',
      reducedMotion: 'reduce', offline: offline && engine !== 'webkit',
    })
    const errors = []
    page.setDefaultTimeout(18000)
    await page.clock.setFixedTime(new Date('2027-01-03T21:00:00Z'))
    page.on('pageerror', err => errors.push(err.message))
    await page.route(/^https?:/i, r => {
      const url = r.request().url()
      if (offline || !url.startsWith(root) || /private-search|secret-path/i.test(url + r.request().postData())) {
        errors.push('Unexpected request: ' + url)
        return r.abort()
      }
      return r.continue()
    })
    const btn = name => page.getByRole('button', { name, exact: true })
    const click = name => btn(name).click()
    const area = name => page.getByRole('textbox', { name, exact: true })
    const available = area('Keep available')
    const blocked = area('Keep blocked')
    const source = page.getByRole('combobox', { name: 'Preview Space' })
    const moment = page.locator('.tf-moment h2')
    const shot = async name => {
      if (engine === 'chromium') await page.screenshot({
        path: 'output/proof/time-' + name + '.png', fullPage: true, animations: 'disabled',
      })
    }
    const sizes = async stage => {
      for (const width of [320,360,390,425,580,720,800,960,1024,1120,1280,1440]) {
        await page.setViewportSize({ width, height: 960 })
        const problem = await page.evaluate(() => [...document.querySelectorAll('.tf, .tf-paper, .tf-header, .tf-options, .tf-row, .tf-moment, .tf-source, .tf-copy, .wk-dialog, .tf-track-row, .tf-custom, .tf-feature, html')]
          .filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
          .map(n => [n.className, n.clientWidth, n.scrollWidth]))
        assert.deepEqual(problem, [], stage + ' ' + width + ' ' + JSON.stringify(problem))
        if (width === 390 && stage === 'first' && !offline) await shot('phone')
      }
    }
    await page.goto(offline ? local + '#time' : root + 'app/time')
    await btn('Save to calendar').waitFor()
    assert.equal(await moment.textContent(), '08:00–09:00')
    assert.equal(await page.locator('.tf-chart button').count(), 7)
    assert.equal(await page.locator('.tf input[type=file]').isVisible(), false)
    await sizes('first')
    await shot(offline ? 'offline' : 'desktop')

    // Voice control can use the on-screen labels. Full dates and the first
    // opening stay available as descriptions of the chart buttons.
    const dayChoices = page.getByRole('group', { name: 'Choose a day' })
    const today = dayChoices.getByRole('button', { name: 'Today 08:00', exact: true })
    assert.match(await today.getAttribute('title'), /Monday.*4 Jan.*first start 08:00/)
    for (const n of [25, 45, 60, 90]) {
      const control = btn(n + ' minutes')
      assert.equal(await control.innerText(), String(n))
    }
    const slider = page.getByRole('slider', { name: 'Adjust start time' })
    await slider.press('End')
    assert.equal(await moment.textContent(), '19:00–20:00')
    await page.locator('.tf-chart button').nth(1).press('Enter')
    assert.equal(await moment.textContent(), '08:00–09:00')
    await slider.press('ArrowRight')
    assert.equal(await moment.textContent(), '08:01–09:01')
    const [download] = await Promise.all([page.waitForEvent('download'), click('Save to calendar')])
    assert.equal(download.suggestedFilename(), 'Focus-time.ics')
    const calendar = await readFile(await download.path(), 'utf8')
    assert.match(calendar, /DTSTART:20270104T210100Z\r\nDTEND:20270104T220100Z/)
    assert.match(calendar, /CLASS:PRIVATE/)
    assert.doesNotMatch(calendar, /cursor|chatgpt|studio|australia|private-search|URL:/i)
    await available.fill('https://private-search.example/secret-path?key=redacted')
    await blocked.fill('private-search.example')
    await page.locator('.tf-fields [role=alert]').waitFor()
    assert.equal(await available.inputValue(), 'private-search.example')
    assert.equal(await btn('Save to calendar').count(), 0)
    await blocked.fill('chatgpt.com')
    await click('Custom')
    await page.getByLabel('From', { exact: true }).fill('23:00')
    await page.getByLabel('Until', { exact: true }).fill('00:15')
    await click('90 minutes')
    await btn('Try 1h 15m').waitFor()
    await sizes('short')
    await click('Try 1h 15m')
    assert.equal(await moment.textContent(), '23:00–00:15')
    await click('Reset')
    await available.fill('chatgpt.com')
    await blocked.fill('')
    await page.locator('.tf-empty').waitFor()
    await page.getByText('Closest policy', { exact: true }).waitFor()
    await click('Design')
    await page.locator('.tf-options').getByRole('button', { name: 'Study', exact: true }).click()
    await click('Any time')
    await btn('Save to calendar').waitFor()
    await click('Reset')
    await source.selectOption('1')
    assert.equal(await moment.textContent(), '15:30–16:30')
    await source.selectOption('0')
    const upload = page.getByLabel('Open a Space in Time finder')
    await upload.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{') })
    await page.getByText('Search paused').waitFor()
    assert.equal(await btn('Save to calendar').count(), 0)
    await upload.setInputFiles(resolve('output/proof/Aegis-Studio.json'))
    await btn('Save to calendar').waitFor()
    assert.equal(await source.inputValue(), 'file')
    if (offline) {
      await click('Spaces')
      await click('Saved spaces')
      await click('Save Studio here')
      await page.getByLabel('Space name').fill('Code mornings')
      await click('Confirm save')
      await click('Preview')
      await click('Find time')
      assert.equal(await source.inputValue(), 'open')
      await click('Compare saved Spaces')
      await btn('Compare selected (1)').waitFor()
      await sizes('library')
      await click('Compare selected (1)')
      await page.locator('.tf-compare').getByText('1 · Code mornings').click()
      assert.match(await source.inputValue(), /^saved-/)
      await click('Clear comparison')
      await click('Back to Spaces')
      await page.getByText('Previewing Code mornings. Your draft has not changed.').waitFor()
    }
    const stored = await page.evaluate(() => {
      try { return JSON.stringify([localStorage,sessionStorage]) } catch { return '' }
    })
    assert.doesNotMatch(stored, /private-search|secret-path|redacted/)
    assert.deepEqual(errors, [])
    await page.close()
    console.log(engine, offline ? 'offline' : 'web', 'passed Time finder, 12 widths, private calendar, day picks, overnight times and recovery.')
  }
  // Both 01:00 starts on the fall-back Sunday must remain distinguishable,
  // even when a session fills the entire period and has no slider.
  const page = await browser.newPage({
    timezoneId: 'America/New_York', locale: 'en-US', viewport: { width: 320, height: 740 },
  })
  await page.clock.setFixedTime(new Date('2027-11-07T04:01:00Z'))
  await page.goto(local + '#time')
  page.setDefaultTimeout(9000)
  await page.getByRole('textbox', { name: 'Keep available', exact: true }).fill('files.example')
  await page.getByRole('button', { name: '25 minutes' }).click()
  await page.getByRole('button', { name: 'Custom', exact: true }).click()
  await page.getByLabel('From', { exact: true }).fill('01:00')
  await page.getByLabel('Until', { exact: true }).fill('01:25')
  const starts = page.getByRole('group', { name: 'Available periods' }).getByRole('button')
  await starts.nth(1).waitFor()
  for (const i of [0, 1]) {
    const offset = 'UTC−' + (4 + i) + ':00'
    assert.match(await starts.nth(i).textContent(), new RegExp('01:00 ' + offset))
    await starts.nth(i).click()
    assert.equal(await page.locator('.tf-adjust small').textContent(), offset)
    const [file] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Save to calendar' }).click(),
    ])
    assert.ok((await readFile(await file.path(), 'utf8')).includes('DTSTART:20271107T0' + (5 + i) + '0000Z'))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await page.close()
  console.log(engine, 'distinguished both occurrences of 01:00 and exported separate calendar times.')
} finally {
  await browser.close()
  await server.close()
}
