// End-to-end popup checks require a disposable Chromium profile with the
// unpacked MV3 extension. No live web services or personal profile are used.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import pack from '../extension/rules/pack.json' with { type: 'json' }

const ext = resolve('extension')
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, viewport: { width: 370, height: 600 },
  args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext, '--disable-background-networking'],
})
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 12000 })
  const popup = await context.newPage()
  popup.setDefaultTimeout(6000)
  const errors = []
  popup.on('pageerror', error => errors.push(error.message))
  popup.on('request', request => { if (request.url().startsWith('http')) errors.push('External network request') })
  await popup.goto('chrome-extension://' + new URL(worker.url()).host + '/popup.html')
  const click = selector => popup.locator(selector).click()
  const has = (selector, text) => popup.locator(selector).filter({ hasText: text }).waitFor()
  await has('#status', 'Browser protection active')
  await click('[data-policy-id="focus"]')
  await has('#verification', 'Revision 2')
  await has('#inherited-count', '6 sites')
  await click('#example')
  await has('#trace', 'via parent openai.com')
  await click('#require-work')
  await has('#error', 'must keep working')
  await has('#requirements', 'Conflict')
  await mkdir('output/playwright', { recursive: true })
  await popup.screenshot({ path: 'output/playwright/extension-conflict.png', fullPage: true })
  await click('#review-exception')
  assert.equal(await popup.inputValue('#allow-input'), 'api.openai.com')
  await popup.fill('#allow-input', 'https://API.OpenAI.com.:443/private')
  await has('#allow-scope', 'api.openai.com and all its subdomains')
  await click('#allow-form button')
  await has('#verification', 'Revision 3')
  await has('#requirements', 'Matches')
  await has('#trace', 'Allow exception')
  await click('details:has(#policy-file) summary')
  const focus = pack.policies.find(p => p.id === 'focus')
  const raw = JSON.stringify({
    kind: 'aegis-policy', version: 1, rulePackVersion: pack.version, createdAt: new Date().toISOString(),
    settings: {
      activePolicyId: focus.id, strictMode: focus.strict, exportFormat: 'hosts',
      enabledCategories: Object.fromEntries(pack.services.map(s => [s.category, focus.block.includes(s.category)])),
      allowDomains: ['api.openai.com'], blockDomains: ['chat.aegis.test'],
    },
  })
  await popup.setInputFiles('#policy-file', { name: 'policy.json', mimeType: 'application/json', buffer: Buffer.from(raw) })
  await has('#preview', 'chat.aegis.test')
  await click('#apply-import')
  await has('#verification', 'Revision 4')
  await has('#requirements', 'api.openai.com')
  await has('#block-list', 'chat.aegis.test')
  await click('#undo')
  await has('#verification', 'Revision 5')
  await has('#block-list', 'No exceptions')
  await has('#requirements', 'api.openai.com')
  const receipt = await popup.locator('#receipt').textContent()
  assert.equal(JSON.parse(receipt).kind, 'undo')
  assert.ok(!receipt.includes('openai') && !receipt.includes('/private'))
  // Exercise a window surrounding the current local time, including midnight.
  // Select every starting day so this test works in any CI timezone.
  await click('#weekly > summary')
  await popup.selectOption('#weekly-policy', 'strict-no-ai')
  await click('#weekly-days [data-day="6"]')
  await click('#weekly-days [data-day="0"]')
  await popup.fill('#weekly-end', '09:00')
  await has('#weekly-warning', 'different start and end')
  assert.ok(await popup.isDisabled('#weekly-save'))
  const [start, end] = await popup.evaluate(() => {
    const date = new Date()
    const time = hour => String((hour + 24) % 24).padStart(2, '0') + ':00'
    return [time(date.getHours() - 2), time(date.getHours() + 2)]
  })
  await popup.fill('#weekly-start', start)
  await popup.fill('#weekly-end', end)
  await has('#weekly-changes', 'blocks added')
  await click('#weekly-save')
  await has('#weekly-badge', 'Active')
  await has('#profile', 'Strict no-AI')
  await has('#verification', 'Revision 6')
  const scheduled = JSON.parse(await popup.locator('#receipt').textContent())
  assert.equal(scheduled.kind, 'schedule')
  assert.notEqual(scheduled.digest, JSON.parse(receipt).digest)
  assert.ok(await popup.isDisabled('#policy-file'))
  assert.ok(await popup.isHidden('#undo'))
  const runtime = () => popup.evaluate(async () => ({
    alarm: !!(await chrome.alarms.get('aegis-schedule')),
    base: (await chrome.storage.local.get('activePolicyId')).activePolicyId,
    codingBlocked: (await chrome.declarativeNetRequest.getDynamicRules()).some(rule => rule.condition.urlFilter === '||cursor.com^'),
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }))
  assert.deepEqual(await runtime(), { alarm: true, base: 'focus', codingBlocked: true, overflow: false })
  await popup.locator('#weekly').evaluate(node => node.scrollIntoView({ block: 'start' }))
  await popup.screenshot({ path: 'output/playwright/extension-schedule.png' })
  await popup.reload()
  await has('#weekly-badge', 'Active')
  const recheck = await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'aegis:reconcile' }))
  assert.equal(recheck.receipt.revision, scheduled.revision)
  await popup.selectOption('#pause-duration', '0')
  await click('#pause')
  await has('#status', 'Policy paused')
  await has('#weekly-badge', 'Paused')
  await click('#pause')
  await has('#weekly-badge', 'Active')
  await click('#weekly > summary')
  await click('#weekly-off')
  await has('#weekly-badge', 'Off')
  await has('#profile', 'Focus')
  assert.equal(JSON.parse(await popup.locator('#receipt').textContent()).digest, JSON.parse(receipt).digest)
  assert.deepEqual(await runtime(), { alarm: false, base: 'focus', codingBlocked: false, overflow: false })
  assert.deepEqual(errors, [])
  console.log('Passed popup preflight, exception, import, proof, undo, recurring schedule, pause and restoration')
} finally {
  await context.close()
}
