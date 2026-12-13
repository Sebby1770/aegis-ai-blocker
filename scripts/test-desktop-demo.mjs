// Exercise the stock desktop bridge with an isolated demo profile. The build
// under test never calls OS elevation or writes to the system hosts file.
import { _electron as electron } from 'playwright'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const profile = await mkdtemp(path.join(tmpdir(), 'aegis-demo-'))
let app
try {
  app = await electron.launch({
    args: ['--user-data-dir=' + profile, '.'],
    env: { ...process.env, AEGIS_DESKTOP_DEMO: '1' },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.getByText('Preview mode · no system changes').waitFor()
  assert.equal(await page.evaluate(async () => (await window.aegisDesktop.getStatus()).demo), true)
  await button('Focus').click()
  await button('Policy checks').click()
  await page.getByText('6 catalog differences with the browser extension').waitFor()
  await page.getByLabel('Hostname to test').fill('https://chatgpt.com/private')
  await button('Add check').click()
  assert.ok(await button('Turn protection on').isDisabled())
  const picker = page.locator('input[type=file]')
  const upload = async (buffer) =>
    picker.setInputFiles({ name: 'policy.json', mimeType: 'application/json', buffer })
  await upload(Buffer.alloc(256 * 1024 + 1))
  await page.getByText('Choose a policy backup no larger than 256 KB.').waitFor()
  const settings = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('aegis.desktop.preferences.v1')),
  )
  const data = Buffer.from(
    JSON.stringify({
      kind: 'aegis-policy',
      version: 1,
      rulePackVersion: 'fixture',
      createdAt: new Date().toISOString(),
      settings: {
        ...settings,
        mustWork: ['api.openai.com'],
        mustBlock: ['openai.com'],
        blockDomains: ['example.test'],
      },
    }),
  )
  await upload(data)
  await page.getByText('3 checks · 1 conflict').waitFor()
  await button('Cancel import').click()
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('aegis.desktop.preferences.v1')).blockDomains.length,
    ),
    0,
  )
  await upload(data)
  await button('Replace draft').click()
  await page.getByText('Draft imported. Installed rules are unchanged.').waitFor()
  const draft = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('aegis.desktop.preferences.v1')),
  )
  assert.deepEqual(draft.mustWork, ['chatgpt.com', 'api.openai.com'])
  assert.deepEqual(draft.mustBlock, ['openai.com'])
  assert.ok(await button('Turn protection on').isDisabled())
  assert.equal(
    await page.evaluate(async () => (await window.aegisDesktop.getStatus()).enabled),
    false,
  )
  await button('Edit exceptions').click()
  await page.getByLabel('Domain to allow').fill('chatgpt.com')
  await button('Add allow exception').click()
  await button('Turn protection on').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Turn protection on' }).click()
  await page.getByText('Protection is on', { exact: true }).waitFor()
  const active = await page.evaluate(() => window.aegisDesktop.getStatus())
  assert.ok(
    active.enabled &&
      active.domains.includes('example.test') &&
      !active.domains.includes('chatgpt.com'),
  )
  const stale = await page.evaluate(() => window.aegisDesktop.disable('0'.repeat(64)))
  assert.ok(stale.error && stale.revision === active.revision)
  await button('Recovery').click()
  await button('Review previous rules').click()
  await button('Restore previous rules').click()
  await page.getByText('Protection is off', { exact: true }).waitFor()
  await button('Forget snapshot').click()
  assert.equal(await page.evaluate(() => localStorage.getItem('aegis.desktop.recovery.v1')), null)
  assert.deepEqual(errors, [])
  console.log(
    'Desktop demo passed JSON transfer, conflict, exception, review, readback, stale edit, undo and local clearing.',
  )
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true })
}
