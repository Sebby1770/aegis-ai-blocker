import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const root = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const safariFile = await readFile('rules/generated/safari.json')
const offline = pathToFileURL(resolve('output/proof/Aegis-Planner.html')).href
await mkdir('output/proof', { recursive: true })
try {
  for (const portable of [false, true]) {
    const ctx = await browser.newContext({
      reducedMotion: 'reduce',
      offline: portable,
      serviceWorkers: 'block',
      viewport: { width: 1440, height: 990 },
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(13000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) => {
      const r = route.request()
      if (
        (portable ? r.url().split('#')[0] !== offline : !r.url().startsWith(root)) ||
        /private-lab|secret-path|school-work/.test(r.url() + r.postData())
      ) {
        errors.push(r.url())
        return route.abort()
      }
      return route.continue()
    })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const click = (name) => button(name).click()
    const shot = (name) =>
      page.screenshot({
        path: 'output/proof/' + name + '.png',
        fullPage: true,
        animations: 'disabled',
      })
    const wait = (text) => page.getByText(text, { exact: true }).first().waitFor()
    const storage = async () => {
      if (portable) return page.evaluate(() => localStorage.length + sessionStorage.length)
      await page.locator('[data-draft-status="saved"]').waitFor()
      return page.evaluate(() => localStorage.getItem('aegis.rules.v2'))
    }
    const download = async (name) => {
      const [file] = await Promise.all([page.waitForEvent('download'), click(name)])
      return readFile(await file.path(), 'utf8')
    }
    async function responsive(stage) {
      for (const width of [320, 390, 540, 715, 800, 851, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: 990 })
        const issues = await page.evaluate(() => {
          const limit = document.documentElement.clientWidth
          return [
            ...document.querySelectorAll('.policy-lab,.policy-lab *, .nav-item,.portable-nav'),
          ]
            .filter((el) => {
              if (!el.offsetWidth || el.closest('[hidden]')) return false
              const r = el.getBoundingClientRect()
              return (
                r.right > limit + 1 ||
                r.left < -1 ||
                (!el.classList.contains('lab-hero') &&
                  el.tagName !== 'INPUT' &&
                  el.scrollWidth > el.clientWidth + 2 &&
                  el.clientWidth > 0 &&
                  el.tagName !== 'TEXTAREA' &&
                  el.tagName !== 'SELECT' &&
                  el.tagName !== 'svg')
              )
            })
            .map((el) => [el.tagName, el.className, el.clientWidth, el.scrollWidth])
            .slice(0, 6)
        })
        assert.deepEqual(issues, [], stage + ' at ' + width + 'px ' + JSON.stringify(issues))
        if (width === 390 && stage === 'demo' && !portable) await shot('lab-mobile')
      }
    }
    await page.goto(portable ? offline + '#lab' : root + 'app/lab')
    await page.locator('.lab-overline').filter({ hasText: 'Developer example' }).waitFor()
    const before = await storage()
    await responsive('demo')
    if (!portable) await shot('policy-lab')
    await page.getByLabel('Preview a policy').selectOption('focus')
    await page.locator('.lab-domain').filter({ hasText: 'api.openai.com' }).click()
    await page
      .getByText(/Inherited block · openai.com/)
      .first()
      .waitFor()
    await responsive('expanded')
    await click('Rule files')
    await responsive('exports')
    await click('Apps')
    await click('Return to draft')
    await click('Classroom')
    await page.locator('.lab-overline').filter({ hasText: 'Classroom example' }).waitFor()
    await click('Add sites')
    await responsive('editor')
    const input = page.getByLabel('Sites and goals')
    await input.fill('domain,goal\nprivate-lab.example,allow\nprivate-lab.example,block')
    await click('Check sites')
    await page.getByRole('alert').filter({ hasText: 'conflicts' }).waitFor()
    await input.fill('previous.example,allow')
    for (const buffer of [Buffer.from([0xff]), Buffer.alloc(256 * 1024 + 1)]) {
      await page.getByLabel('Site list file').setInputFiles({
        name: 'bad.csv',
        mimeType: 'text/csv',
        buffer,
      })
      await page.getByRole('alert').filter({ hasText: 'Could not read this file' }).waitFor()
      assert.equal(await input.inputValue(), 'previous.example,allow')
      assert.ok(await button('Check sites').isDisabled())
    }
    await input.fill('edited.example,block')
    assert.ok(await button('Check sites').isEnabled())
    await page.getByLabel('Site list file').setInputFiles({
      name: 'broken.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from([0xff]),
    })
    await page.getByRole('alert').filter({ hasText: 'Could not read this file' }).waitFor()
    await page.getByLabel('Site list file').setInputFiles({
      name: 'school-work.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'site,goal\nhttps://private-lab.example/secret-path,block\napi.openai.com,allow\nchatgpt.com,block\nCHATGPT.COM,block\nwww.perplexity.ai,check',
      ),
    })
    await page.getByRole('button', { name: 'Check sites', exact: true }).click()
    await wait('1 duplicate row merged.')
    assert.equal(await storage(), before)
    const summary = await download('Summary')
    assert.equal(JSON.parse(summary).sites, 4)
    assert.doesNotMatch(summary, /private-lab|secret-path|openai|perplexity|chatgpt|school-work/)
    const csv = await download('Private CSV')
    assert.match(csv, /private-lab.example,block/)
    assert.doesNotMatch(csv, /secret-path|https/)
    await page.getByLabel('Find a site').fill('PRIVATE-LAB')
    assert.equal(await page.locator('.lab-record').count(), 1)
    await page.getByLabel('Find a site').fill('')
    await page.getByLabel('Goal for www.perplexity.ai').selectOption('block')
    await click('Compare fixes')
    await responsive('candidates')
    await page.locator('.lab-options button').filter({ hasText: 'Focus' }).click()
    await wait('Review Focus')
    await responsive('approval')
    assert.equal(await storage(), before)
    await click('Approve draft')
    await wait('Draft updated. Installed rules are unchanged.')
    const saved = await storage()
    if (portable) assert.equal(saved, 0)
    else {
      assert.match(saved, /private-lab.example/)
      assert.doesNotMatch(saved, /secret-path|school-work/)
    }
    await click('Undo edit')
    assert.equal(await storage(), before)
    await click('Add sites')
    await click('Use full catalog')
    await click('Check sites')
    await click('Next')
    await click('Previous')
    await page.getByLabel('Filter site results').selectOption('High risk')
    assert.ok((await page.locator('.lab-record').count()) > 0)
    page.once('dialog', (d) => d.accept())
    await click('Clear list')
    await page.locator('.lab-overline').filter({ hasText: 'Empty list' }).waitFor()
    if (portable) {
      await click('Device center')
      await page.getByText('Check multiple rule files', { exact: true }).click()
      await page.getByLabel('Rule files to verify').setInputFiles([
        { name: 'renamed-rules', mimeType: 'application/octet-stream', buffer: safariFile },
        { name: 'unknown.json', mimeType: 'application/json', buffer: Buffer.from('invalid') },
      ])
      await wait('1 of 2 files match')
      const fileReport = JSON.parse(await download('File summary'))
      assert.deepEqual(fileReport.matched, ['safari'])
      assert.equal(fileReport.different, 1)
      assert.equal(await storage(), 0)
    }
    assert.deepEqual(errors, [])
    await ctx.close()
  }
  console.log(
    'Policy lab passed CSV, predictions, privacy, nine widths, approved changes, undo and offline file review.',
  )
} finally {
  await browser.close()
  await server.close()
}
