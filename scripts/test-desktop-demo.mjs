// Exercise the stock desktop bridge with an isolated demo profile. The build
// under test never calls OS elevation or writes to the system hosts file.
import { _electron as electron } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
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
  assert.equal(
    await page.evaluate(async () => (await window.aegisDesktop.getStatus()).demo),
    true,
  )
  await button('Focus').click()
  await button('Customize').click()
  const categories = page.getByRole('dialog')
  await categories.getByRole('checkbox', { name: 'AI APIs' }).check()
  await categories.getByRole('checkbox', { name: 'Strict mode' }).check()
  await button('Update draft').click()
  const modified = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('aegis.desktop.preferences.v1')),
  )
  assert.equal(modified.enabledCategories.api, true)
  assert.equal(modified.strictMode, true)
  assert.equal(
    (await page.evaluate(() => window.aegisDesktop.getStatus())).enabled,
    false,
  )
  await button('Undo draft edit').click()
  assert.equal(await button('Focus').getAttribute('aria-pressed'), 'true')
  await button('Save or switch').click()
  const save = async (name) => {
    await page.getByLabel('Copy name').fill(name)
    await button('Save copy').click()
    await button('Review ' + name).waitFor()
  }
  await save('Work')
  await page.reload()
  await button('Library').click()
  await button('Review Work').waitFor()
  await button('Policy checks').click()
  await page.getByText('6 catalog differences with the browser extension').waitFor()
  await page.getByLabel('Hostname to test').fill('https://chatgpt.com/private')
  await button('Add check').click()
  assert.ok(await button('Turn protection on').isDisabled())
  const picker = page.locator('input[type=file]')
  const upload = async (buffer) =>
    picker.setInputFiles({
      name: 'policy.json',
      mimeType: 'application/json',
      buffer,
    })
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
      () =>
        JSON.parse(localStorage.getItem('aegis.desktop.preferences.v1'))
          .blockDomains.length,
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
    await page.evaluate(
      async () => (await window.aegisDesktop.getStatus()).enabled,
    ),
    false,
  )
  await button('Edit exceptions').click()
  await page.getByLabel('Domain to allow').fill('chatgpt.com')
  await button('Add allow exception').click()
  await button('Turn protection on').click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Turn protection on' })
    .click()
  await page.getByText('Protection is on', { exact: true }).waitFor()
  const active = await page.evaluate(() => window.aegisDesktop.getStatus())
  assert.ok(
    active.enabled &&
      active.domains.includes('example.test') &&
      !active.domains.includes('chatgpt.com'),
  )
  const stale = await page.evaluate(() =>
    window.aegisDesktop.disable('0'.repeat(64)),
  )
  assert.ok(stale.error && stale.revision === active.revision)
  await button('Library').click()
  await save('Study')
  assert.equal(await page.getByText('Matches draft', { exact: true }).count(), 1)
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({
    path: 'output/playwright/desktop-library.png',
    fullPage: true,
    scale: 'css',
    animations: 'disabled',
    style: '.toast { visibility: hidden }',
  })
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(760, 620),
  )
  await page.waitForFunction(() => window.innerWidth <= 760)
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  )

  // Route the real Electron download into this disposable profile, without
  // presenting the operating system's Save dialog or using Downloads.
  const target = path.join(profile, 'aegis-policy.json')
  const captureDownload = (filename) =>
    app.evaluate(
      ({ session }, target) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('No policy file downloaded')),
            10000,
          )
          session.defaultSession.once('will-download', (_event, item) => {
            item.setSavePath(target)
            item.once('done', (_event, state) => {
              clearTimeout(timer)
              resolve(state)
            })
          })
        }),
      filename,
    )
  const exported = captureDownload(target)
  await button('Export draft JSON').click()
  assert.equal(await exported, 'completed')
  const file = JSON.parse(await readFile(target, 'utf8'))
  assert.equal(file.kind, 'aegis-policy')
  assert.deepEqual(file.settings.mustWork, ['chatgpt.com', 'api.openai.com'])
  assert.deepEqual(file.settings.allowDomains, ['chatgpt.com'])
  assert.deepEqual(file.settings.blockDomains, ['example.test'])
  assert.equal(file.settings.revision, undefined)
  await button('Review Work').click()
  const review = page.getByRole('dialog')
  await review.getByText('3 checks · 1 conflict').waitFor()
  await review.getByText('Removed allow exceptions (1)').waitFor()
  await review.getByText('Removed extra blocks (1)').waitFor()
  await button('Use as draft').click()
  assert.ok(await button('Apply changes').isDisabled())
  assert.equal(
    (await page.evaluate(() => window.aegisDesktop.getStatus())).revision,
    active.revision,
  )
  await button('Undo draft edit').click()
  assert.equal(await button('Apply changes').count(), 0)
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('aegis.desktop.preferences.v1')),
    ),
    file.settings,
  )
  await button('Delete Work').click()
  await button('Cancel').click()
  await button('Delete Work').click()
  await button('Delete copy').click()
  assert.equal(await button('Review Work').count(), 0)
  await button('Review Study').waitFor()
  await button('Recovery').click()
  assert.ok(await button('Save receipt').isDisabled())
  await button('Review previous rules').click()
  await button('Restore previous rules').click()
  await page.getByText('Protection is off', { exact: true }).waitFor()
  await button('Review previous rules').click()
  await button('Restore previous rules').click()
  await page.getByText('Protection is on', { exact: true }).waitFor()
  await button('Diagnostics').click()
  await page.getByText('Installed rules match the last confirmation').waitFor()
  // Simulate an external change through the in-memory demo bridge only.
  const changeOutsideApp = async (domains) =>
    page.evaluate(async (next) => {
      const current = await window.aegisDesktop.getStatus()
      if (!current.demo) throw new Error('Expected isolated demo profile')
      const changed = await window.aegisDesktop.apply(next, current.revision)
      if (changed.error) throw new Error(changed.error)
      window.dispatchEvent(new Event('focus'))
      return changed
    }, domains)
  const altered = await changeOutsideApp([
    ...active.domains.filter((name) => name !== 'openai.com'),
    'chatgpt.com',
  ])
  await page.getByText('Installed rules changed', { exact: true }).waitFor()
  await page.getByText('1 missing', { exact: true }).waitFor()
  await page.getByText('1 unexpected', { exact: true }).waitFor()
  assert.equal(altered.domains.length, active.domains.length)
  await button('Needs review (2)').click()
  assert.equal(await page.locator('.health-sites tbody tr').count(), 2)
  await page.getByText('Compare a list of websites').click()
  const batch = page.getByLabel('One website per line')
  await batch.fill('ok.test\nbad')
  await button('Compare list').click()
  await page.getByText('Enter one valid website address on line 2.').waitFor()
  await batch.fill(
    'https://private-marker.example/hidden?secret=abc\nwww.example.test\nopenai.com',
  )
  await button('Compare list').click()
  await page.getByText('private-marker.example', { exact: true }).waitFor()
  assert.equal(await page.locator('.health-sites tbody tr').count(), 5)
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify(localStorage)),
    /private-marker|secret/,
  )
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  )
  const output = path.join(profile, 'summary.json')
  const summary = captureDownload(output)
  await button('Save summary').click()
  assert.equal(await summary, 'completed')
  const raw = await readFile(output, 'utf8')
  assert.doesNotMatch(
    raw,
    /private-marker|secret|example|openai|chatgpt|[a-f0-9]{64}/,
  )
  assert.equal(JSON.parse(raw).simulated, true)
  assert.equal(JSON.parse(raw).installedConflicts, 2)
  assert.equal(
    (await page.evaluate(() => window.aegisDesktop.getStatus())).revision,
    altered.revision,
  )
  await button('Clear temporary list').click()
  await button('Review repair').click()
  await review.getByText('openai.com', { exact: true }).waitFor()
  const alteredAgain = await changeOutsideApp([
    ...altered.domains,
    'unexpected.test',
  ])
  await page
    .getByText('Installed status changed during review.', { exact: false })
    .waitFor()
  assert.equal(await review.count(), 0)
  await page.reload()
  await page.getByText('Installed rules changed', { exact: true }).waitFor()
  await button('Recovery').click()
  assert.ok(await button('Review previous rules').isDisabled())
  await button('Policy checks').click()
  await page.getByLabel('Hostname to test').fill('example.test')
  await button('Add check').click()
  await button('Diagnostics').click()
  await page
    .getByText('Restoring this list would conflict', { exact: false })
    .waitFor()
  await button('Review repair').click()
  assert.equal(await button('Restore confirmed rules').count(), 0)
  await button('Done').click()
  await button('Undo draft edit').click()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1120, 790),
  )
  await page.waitForFunction(() => window.innerWidth > 1000)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({
    path: 'output/playwright/desktop-diagnostics.png',
    fullPage: true,
    scale: 'css',
    animations: 'disabled',
    style: '.toast {visibility:hidden}',
  })
  await button('Review repair').click()
  await review.getByRole('button', { name: /To remove/ }).click()
  await review.getByText('unexpected.test', { exact: true }).waitFor()
  assert.equal(
    (await page.evaluate(() => window.aegisDesktop.getStatus())).revision,
    alteredAgain.revision,
  )
  await button('Restore confirmed rules').click()
  await page.getByText('Installed rules match the last confirmation').waitFor()
  assert.deepEqual(
    (await page.evaluate(() => window.aegisDesktop.getStatus())).domains,
    active.domains,
  )
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('aegis.desktop.preferences.v1')),
    ),
    file.settings,
  )
  await button('Recovery').click()
  await button('Forget snapshot').click()
  assert.equal(
    await page.evaluate(() => localStorage.getItem('aegis.desktop.recovery.v1')),
    null,
  )
  assert.deepEqual(errors, [])
  console.log(
    'Desktop demo passed local library, JSON import/export, conflict, stale edit, readback, draft undo, recovery, automatic refresh, drift detection, summary privacy and manual repair.',
  )
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true })
}
