// Open both apps from the shipped ZIPs so missing packaged files fail here.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const root = await mkdtemp(join(tmpdir(), 'aegis-packaged-'))
async function unpack(archive, folder) {
  const files = unzipSync(await readFile(archive))
  for (const [key, bytes] of Object.entries(files)) {
    const name = key.replaceAll('\\', '/')
    if (name.endsWith('/')) continue
    assert.ok(!name.includes(':') && !name.split('/').some(part => ['', '..', '.'].includes(part)))
    const target = join(folder, name)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, bytes, { flag: 'wx' })
  }
}

let context
try {
  const ext = join(root, 'extension')
  const edition = join(root, 'Aegis-' + version)
  await unpack('output/Aegis-' + version + '-offline.zip', root)
  await unpack('release/Aegis-Browser-Extension.zip', ext)
  const sums = await readFile(join(edition, 'SHA256SUMS.txt'), 'utf8')
  for (const line of sums.trimEnd().split('\n')) {
    const [, expected, file] = line.match(/^([\da-f]{64})  ([\w .-]+)$/) ?? []
    assert.ok(file)
    const bytes = await readFile(join(edition, file))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, file)
  }

  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext, '--disable-background-networking'],
  })
  context.setDefaultTimeout(15000)
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  const errors = []
  context.on('request', r => { if (/^https?:/.test(r.url())) errors.push('External network request') })
  context.on('weberror', err => errors.push(err.error().message))
  await context.setOffline(true)
  const page = await context.newPage()
  await page.goto(pathToFileURL(join(edition, 'Start here.html')).href)
  const links = await page.locator('[href],[src]').evaluateAll(nodes => nodes.map(n => n.href || n.src))
  for (const link of links) await access(fileURLToPath(link))
  assert.equal(await page.evaluate(() => [...document.images].every(i => i.naturalWidth > 0)), true)
  for (const width of [320, 390, 720, 900, 1366]) {
    await page.setViewportSize({ width, height: 960 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  }
  await page.getByRole('link', { name: /Find a time/ }).click()
  await page.getByRole('button', { name: 'Save to calendar' }).waitFor()
  // Tomorrow's first start is valid regardless of the current minute.
  await page.locator('.tf-chart button').nth(1).click()
  const [event] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save to calendar' }).click(),
  ])
  const ics = await readFile(await event.path(), 'utf8')
  assert.match(ics, /SUMMARY:Focus time/)
  assert.doesNotMatch(ics, /cursor|chatgpt|studio/i)
  await page.goto(pathToFileURL(join(edition, 'Start here.html')).href)
  await page.getByRole('link', { name: /Open Spaces/ }).click()
  await page.getByText('30h more', { exact: true }).first().waitFor()
  await page.getByRole('button', { name: 'Download space', exact: true }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download file' }).click(),
  ])
  const source = join(root, 'studio.json')
  await download.saveAs(source)
  const doc = JSON.parse(await readFile(source, 'utf8'))
  const sample = JSON.parse(await readFile(join(edition, 'Aegis-Studio.json'), 'utf8'))
  assert.deepEqual(doc.policy.settings, sample.policy.settings)
  assert.deepEqual(doc.week, sample.week)

  const popup = await context.newPage()
  await popup.goto('chrome-extension://' + new URL(worker.url()).host + '/popup.html')
  const has = (selector, hasText) => popup.locator(selector).filter({ hasText }).waitFor()
  const rules = () => popup.evaluate(async () =>
    (await chrome.declarativeNetRequest.getDynamicRules()).sort((x, y) => x.id - y.id))
  await has('#status', 'Browser protection active')
  const before = await rules()
  assert.ok(before.length)
  await popup.click('#time-finder')
  await popup.fill('#time-work', 'github.com')
  await popup.fill('#time-block', 'chatgpt.com')
  await popup.click('#time-search')
  await has('#time-status', '2 sites match')
  await popup.click('#time-close')
  assert.deepEqual(await rules(), before)
  await popup.click('#spaces')
  await popup.locator('#space-file').setInputFiles(source)
  await has('#space-name-preview', 'Studio')
  assert.deepEqual(await rules(), before)
  await popup.click('#space-apply')
  await has('#space-message', 'Space applied')
  const installed = await popup.evaluate(() => chrome.storage.local.get(null))
  assert.deepEqual(installed.focusSchedule.windows, doc.week.windows)
  assert.equal(installed.activePolicyId, doc.policy.settings.activePolicyId)
  await popup.click('#space-restore')
  await has('#space-impact', 'Turns off scheduling')
  await popup.click('#space-apply')
  await has('#space-message', 'Space applied')
  await has('#weekly-badge', 'Off')
  assert.deepEqual(await rules(), before)
  assert.deepEqual(errors, [])
  console.log('Packaged planner and extension passed offline download, review, activation and rule restoration.')
} finally {
  await context?.close()
  await rm(root, { recursive: true, force: true })
}
