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
    await page.evaluate(
      async () => (await window.aegisDesktop.getStatus()).demo,
    ),
    true,
  )
  const preferences = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem('aegis.desktop.preferences.v1')),
    )
  const shot = async (name) => {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({
      path: 'output/playwright/desktop-' + name + '.png',
      fullPage: true,
      scale: 'css',
      animations: 'disabled',
      style: '.toast {visibility:hidden}',
    })
  }
  const fit = async () => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    assert.ok(
      overflow <= 0,
      'Desktop content exceeds the window by ' + overflow + 'px',
    )
  }
  await mkdir('output/playwright', { recursive: true })
  const initial = await preferences()
  await shot('first-run')
  // Previewing time, switching policies and testing a URL never contacts the
  // site or writes the Space name, timeline or typed query into preferences.
  await page.getByRole('button', { name: /Already planned a Space/ }).click()
  await button('Open Space').waitFor()
  await fit()
  await shot('spaces-start')
  await button('Study').click()
  await button('Try Study').waitFor()
  await button('After hours').click()
  await button('Try After hours').waitFor()
  await button('Studio').click()
  await button('Try Studio').click()
  const verdict = page.locator('.space-verdicts strong').last()
  assert.equal(await verdict.innerText(), 'No entry')
  await fit()
  await shot('spaces')
  await button('Find time').click()
  await button('Save to calendar').waitFor()
  assert.equal(await page.getByRole('combobox', { name: 'Preview Space', exact: true }).inputValue(), 'open')
  await page.getByLabel('Include desktop entries').check()
  await fit()
  await shot('time-finder')
  await page.getByRole('textbox', { name: 'Keep available', exact: true }).fill('https://private-marker.example/path?secret=1')
  await button('90 minutes').click()
  assert.equal(await page.getByRole('textbox', { name: 'Keep available', exact: true }).inputValue(), 'private-marker.example')
  await page.getByRole('textbox', { name: 'Keep blocked', exact: true }).fill('private-marker.example')
  await page.locator('.tf-fields [role=alert]').waitFor()
  assert.equal(await button('Save to calendar').count(), 0)
  await button('Reset').click()
  await button('Save to calendar').waitFor()
  assert.deepEqual(await preferences(), initial)
  await button('Spaces').click()
  await page.getByText('92h blocked', { exact: true }).waitFor()
  await button('Preview Saturday').press('Enter')
  assert.equal(await verdict.innerText(), 'Block')
  await page.getByText(/block an extra 76h/).waitFor()
  await button('Preview Monday').press('Enter')
  await page.getByLabel('Preview time', { exact: true }).fill('15:30')
  const spaceProbe = page.getByLabel('Website to preview in Space')
  await spaceProbe.fill('https://private-marker.example/path?key=secret')
  await spaceProbe.blur()
  assert.equal(await spaceProbe.inputValue(), 'private-marker.example')
  await button('Window 1 Focus').click()
  await page.getByLabel('Preview a site check').selectOption('github.com')
  assert.equal(await spaceProbe.inputValue(), 'github.com')
  await spaceProbe.fill('api.openai.com')
  await page.locator('.space-browser').getByText(/Inherited block/).waitFor()
  assert.equal(await verdict.innerText(), 'No entry')
  await button('Review draft changes').click()
  await page.getByRole('dialog').getByText(/Compared with installed entries/).click()
  await fit()
  await shot('spaces-review')
  await page.keyboard.press('Escape')
  assert.deepEqual(await preferences(), initial)
  await button('Review draft changes').click()
  await button('Copy to draft').click()
  assert.equal((await preferences()).activePolicyId, 'focus')
  assert.ok(!(await page.evaluate(() => window.aegisDesktop.getStatus())).enabled)
  await button('Undo draft edit').click()
  assert.deepEqual(await preferences(), initial)
  await button('Spaces').click()
  await button('Close Space').click()
  await button('Try Studio').waitFor()
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /private-marker|secret|Studio|windows/)
  await button('Protection').click()
  await button('Set up step by step').click()
  const choose = (name) =>
    page.locator('.setup-goals button').filter({ hasText: name }).click()
  await choose('Focus')
  await shot('setup')
  await button('Choose sites').click()
  const work = page.getByRole('textbox', { name: 'Keep working' })
  const block = page.getByRole('textbox', { name: 'Keep blocked' })
  await page.getByText('Find sites by service name').click()
  await page.getByLabel('Find a service').fill('anthropic.com')
  await button('Keep blocked for Anthropic Claude').click()
  await shot('sites')
  assert.deepEqual((await block.inputValue()).split('\n'), [
    'claude.ai',
    'console.anthropic.com',
    'anthropic.com',
  ])
  await page.getByText('Find sites by service name').click()
  await button('Clear entries').click()
  await work.fill('chatgpt.com\ninvalid')
  await button('Review draft').click()
  await page.getByText(/Keep working line 2/).waitFor()
  await work.fill('chatgpt.com')
  await block.fill('chatgpt.com')
  await button('Review draft').click()
  await page.getByText(/has opposing checks/).waitFor()
  await block.fill('www.chatgpt.com')
  await button('Review draft').click()
  await page.getByText(/No safe automatic fix/).waitFor()
  assert.equal(await button('Preview fixes').count(), 0)
  assert.ok(await button('Save draft').isDisabled())
  await button('Edit sites').click()
  await work.fill('https://chatgpt.com/private?token=dropped\napi.openai.com')
  await block.fill('extra.example\nclaude.ai')
  await button('Review draft').click()
  assert.ok(await button('Save draft').isDisabled())
  await button('Show conflicts only').click()
  assert.equal(await page.locator('.setup-checks details').count(), 2)
  await button('Preview fixes').click()
  await page.getByText('All desktop checks match with these fixes').waitFor()
  assert.equal(await page.locator('.setup-checks details').count(), 4)
  await shot('review')
  await page.getByText(/Compared with your draft/).click()
  await page
    .getByLabel('Compared with your draft')
    .getByText('+ Block www.extra.example', { exact: true })
    .waitFor()
  await page
    .getByText('− Remove block for chatgpt.com', { exact: true })
    .waitFor()
  await button('Remove fixes').click()
  assert.ok(await button('Save draft').isDisabled())
  await button('Preview fixes').click()
  assert.deepEqual(await preferences(), initial)
  await button('Save and review installation').click()
  await page.getByRole('dialog').getByText('Review hostnames').waitFor()
  assert.equal(
    (await page.evaluate(() => window.aegisDesktop.getStatus())).enabled,
    false,
  )
  await button('Close review').click()
  const prepared = await preferences()
  assert.deepEqual(prepared.allowDomains, ['chatgpt.com'])
  assert.deepEqual(prepared.blockDomains, ['extra.example'])
  assert.deepEqual(prepared.mustWork, ['chatgpt.com', 'api.openai.com'])
  assert.deepEqual(prepared.mustBlock, ['extra.example', 'claude.ai'])
  assert.doesNotMatch(JSON.stringify(prepared), /private|dropped|token=/)
  await button('Undo draft edit').click()
  assert.deepEqual(await preferences(), initial)
  await button('Redo draft edit').click()
  assert.deepEqual(await preferences(), prepared)
  await button('Policy checks').click()
  await button('Add sites in bulk').click()
  await page.getByText('Your existing checks (4)').waitFor()
  await work.fill('private-marker.example')
  await button('Cancel setup').click()
  assert.deepEqual(await preferences(), prepared)
  await button('Undo draft edit').click()
  await button('Focus').click()
  await page.getByRole('heading', { name: 'Review “Focus”' }).waitFor()
  assert.deepEqual(await preferences(), initial)
  await button('Cancel').click()
  assert.ok(await button('Redo draft edit').isEnabled())
  await button('Focus').click()
  await button('Use as draft').click()
  assert.ok(await button('Redo draft edit').isDisabled())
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
  await page
    .getByText('6 catalog differences with the browser extension')
    .waitFor()
  await page.getByLabel('Hostname to test').fill('https://chatgpt.com/private')
  await button('Add check').click()
  assert.ok(await button('Turn protection on').isDisabled())
  await button('Protection').click()
  const beforeFix = await preferences()
  await button('Preview fixes').click()
  await page
    .getByRole('dialog')
    .getByText(/Allow exceptions · 1 added/)
    .click()
  await page
    .getByRole('dialog')
    .locator('details[open] li').filter({ hasText: /chatgpt\.com$/ })
    .waitFor()
  assert.deepEqual(await preferences(), beforeFix)
  await button('Use as draft').click()
  assert.deepEqual((await preferences()).allowDomains, ['chatgpt.com'])
  assert.equal(
    (await page.evaluate(() => window.aegisDesktop.getStatus())).enabled,
    false,
  )
  await button('Undo draft edit').click()
  assert.deepEqual(await preferences(), beforeFix)
  await button('Policy checks').click()
  const picker = page.locator('input[type=file]')
  const upload = async (buffer) =>
    picker.setInputFiles({
      name: 'policy.json',
      mimeType: 'application/json',
      buffer,
    })
  await upload(Buffer.alloc(256 * 1024 + 1))
  await page
    .getByText('Choose a policy backup no larger than 256 KB.')
    .waitFor()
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
  await page
    .getByText('Draft imported. Installed rules are unchanged.')
    .waitFor()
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
  assert.equal(
    await page.getByText('Matches draft', { exact: true }).count(),
    1,
  )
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
  await button('Protection').click()
  await button('Saved').click()
  await button('Review Work').click()
  await review.getByText(/Conflicts \(1\)/).waitFor()
  await fit()
  await page.keyboard.press('Escape')
  assert.deepEqual(await preferences(), file.settings)
  await button('Review Work').click()
  await button('Use as draft').click()
  assert.deepEqual((await preferences()).mustWork, file.settings.mustWork)
  await button('Undo draft edit').click()
  assert.deepEqual(await preferences(), file.settings)
  await button('Library').click()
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
  // Test a user's existing local goals alongside a Space. The file handoff
  // must not copy the schedule to installed hosts or export local checks by default.
  await button('Spaces').click()
  await button('Try Studio').click()
  await fit()
  await shot('spaces-compact')
  await button('Export draft as Space').click()
  await page.getByLabel('Space name').fill('Private study')
  await page.getByLabel(/Include the schedule/).check()
  const spacePath = path.join(profile, 'aegis-space.json')
  const spaceDownload = captureDownload(spacePath)
  await button('Download Space').click()
  assert.equal(await spaceDownload, 'completed')
  const space = JSON.parse(await readFile(spacePath, 'utf8'))
  assert.equal(space.kind, 'aegis-space')
  assert.equal(space.week.windows.length, 4)
  assert.deepEqual(space.policy.settings.mustWork, [])
  assert.deepEqual(space.policy.settings.mustBlock, [])
  assert.deepEqual(space.policy.settings.blockDomains, file.settings.blockDomains)
  await button('Export draft as Space').click()
  await page.getByLabel(/Include site checks/).check()
  const secondSpacePath = path.join(profile, 'with-checks.json')
  const withChecks = captureDownload(secondSpacePath)
  await button('Download Space').click()
  assert.equal(await withChecks, 'completed')
  const privateCopy = JSON.parse(await readFile(secondSpacePath, 'utf8'))
  assert.equal(privateCopy.week, null)
  assert.deepEqual(privateCopy.policy.settings.mustWork, file.settings.mustWork)
  assert.deepEqual(privateCopy.policy.settings.mustBlock, file.settings.mustBlock)
  await button('Review draft changes').click()
  await review.getByText(/Conflicts \(/).waitFor()
  await changeOutsideApp([...active.domains, 'review-change.example'])
  await review.getByText(/installation changed/).waitFor()
  assert.ok(await button('Copy to draft').isDisabled())
  await button('Cancel').click()
  await changeOutsideApp(active.domains)
  await button('Review draft changes').click()
  await button('Copy to draft').click()
  const merged = await preferences()
  assert.ok(merged.mustWork.includes('chatgpt.com') && merged.mustWork.includes('github.com'))
  assert.ok(merged.mustBlock.includes('chatgpt.com'))
  assert.deepEqual(merged.allowDomains, [])
  assert.equal((await page.evaluate(() => window.aegisDesktop.getStatus())).revision, active.revision)
  await button('Undo draft edit').click()
  assert.deepEqual(await preferences(), file.settings)
  await button('Spaces').click()
  const openSpace = buffer => page.getByLabel('Aegis Space file').setInputFiles({
    name:'aegis-space.json', mimeType:'application/json', buffer,
  })
  await openSpace(Buffer.from('{'))
  await page.locator('.desktop-spaces [role=alert]').waitFor()
  assert.equal(await button('Review draft changes').count(),0)
  await openSpace(Buffer.alloc(262145))
  await page.getByText(/Choose a Space file up to 256 KB/).waitFor()
  await openSpace(Buffer.from([255]))
  await page.getByText(/Choose a UTF-8 Space JSON/).waitFor()
  await openSpace(Buffer.from(JSON.stringify(space)))
  await page.getByRole('heading',{name:'Private study'}).waitFor()
  await button('Already your draft').waitFor()
  await fit()
  await openSpace(Buffer.from(JSON.stringify({...space, name:'s'.repeat(48),week:null})))
  await page.getByText('This Space contains a normal policy only.').waitFor()
  assert.equal(await button('Preview Saturday').count(),0)
  await page.getByText('View policy and site checks').click()
  await fit()
  await button('Protection').click()
  await button('Spaces').click()
  await page.getByText('This Space contains a normal policy only.').waitFor()
  assert.deepEqual(await preferences(), file.settings)
  // Cover inspection, scoped draft edits and the native query's privacy
  // boundary using the in-memory bridge and reserved example hosts.
  await button('Protection').click()
  await fit()
  await shot('home-compact')
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1120, 790),
  )
  await page.waitForFunction(() => window.innerWidth > 1000)
  await fit()
  await shot('home')
  await button('Inspect saved sites').click()
  const inspectorText = page.getByLabel('Websites to inspect')
  assert.deepEqual((await inspectorText.inputValue()).split('\n'), [
    ...file.settings.mustWork,
    ...file.settings.mustBlock,
  ])
  await button('Protection').click()
  await button('Inspect AI APIs sites').click()
  assert.match(await inspectorText.inputValue(), /api.openai.com/)
  await button('Protection').click()
  await button('Turn off protection').click()
  await review.getByText('Turn off protection?', { exact: true }).waitFor()
  await button('Close review').click()
  const beforeStep = await preferences()
  await button('History').click()
  await page.getByRole('button', { name: /^Undo 2 edits ·/ }).click()
  await fit()
  await shot('home-history')
  await button('Restore this draft').click()
  assert.notDeepEqual(await preferences(), beforeStep)
  await page.getByRole('button', { name: /^Redo 2 edits ·/ }).click()
  await button('Restore this draft').click()
  assert.deepEqual(await preferences(), beforeStep)
  assert.equal(
    (await page.evaluate(() => window.aegisDesktop.getStatus())).revision,
    active.revision,
  )
  await button('Clear edit history').click()
  await button('Cancel').click()
  await button('Clear edit history').click()
  await button('Clear history').click()
  await page.getByText('No edits in this window').waitFor()
  assert.equal(await button('Undo draft edit').count(), 0)
  assert.deepEqual(await preferences(), beforeStep)
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(760, 620),
  )
  await page.waitForFunction(() => window.innerWidth <= 760)
  await page
    .getByLabel('Website to check')
    .fill('https://api.openai.com/private?a=secret')
  await button('Inspect sites').click()
  assert.equal(
    await page.evaluate(() =>
      window.aegisDesktop.checkSites(['https://example.test/private']),
    ),
    null,
  )
  assert.equal(
    await page.evaluate(() =>
      window.aegisDesktop.checkSites(Array(101).fill('example.test')),
    ),
    null,
  )
  const addresses = page.getByLabel('Websites to inspect')
  assert.equal(await addresses.inputValue(), 'api.openai.com')
  await addresses.fill('invalid')
  await button('Inspect sites').click()
  await page
    .getByRole('alert')
    .filter({ hasText: /one valid website/ })
    .waitFor()
  await addresses.fill(
    'https://api.openai.com/private?secret=abc\nwww.claude.ai\nchatgpt.com\nlocal.example\nredirect.example\nnew.example\nnew.example',
  )
  await button('Inspect sites').click()
  await page.getByText('6 sites checked').waitFor()
  await fit()
  await button('Edit list').click()
  assert.doesNotMatch(await addresses.inputValue(), /private|secret/)
  await button('Inspect sites').click()
  await page.getByText('6 sites checked').waitFor()
  const site = (host) =>
    page.locator('.si-row button').filter({ hasText: host })
  await site('api.openai.com').click()
  await page.getByText(/The installed entry for openai.com/).waitFor()
  await page.getByText(/Inherited block · openai.com/).waitFor()
  await site('www.claude.ai').click()
  await page.getByText(/Explicit www alias/).waitFor()
  await fit()
  await shot('inspector-compact')
  const sitesFilter = page.getByLabel('Filter inspected sites')
  await sitesFilter.selectOption('other')
  assert.equal(await page.locator('.si-row').count(), 2)
  await site('local.example').click()
  await page.getByText(/Another rule points/).waitFor()
  await sitesFilter.selectOption('all')
  const siteTarget = path.join(profile, 'site-summary.json')
  const aggregate = captureDownload(siteTarget)
  await button('Save counts').click()
  assert.equal(await aggregate, 'completed')
  const counts = await readFile(siteTarget, 'utf8')
  assert.equal(JSON.parse(counts).otherMappings, 2)
  assert.equal(JSON.parse(counts).simulated, true)
  assert.doesNotMatch(
    counts,
    /secret|private|example|openai|claude|com\b|revision|[a-f0-9]{64}/,
  )
  const select = (host) =>
    page.getByRole('checkbox', { name: 'Select ' + host, exact: true })
  await select('www.claude.ai').check()
  await button('Preview edits').click()
  await page.getByText(/An exception for a www alias/).waitFor()
  await select('www.claude.ai').uncheck()
  await select('api.openai.com').check()
  await button('Preview edits').click()
  await page.getByText(/Conflicts with saved checks/).waitFor()
  assert.ok(await button('Save draft edits').isDisabled())
  await button('Edit selection').click()
  await select('api.openai.com').uncheck()
  await select('new.example').check()
  await site('api.openai.com').click()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1120, 790),
  )
  await page.waitForFunction(() => window.innerWidth > 1000)
  await fit()
  await shot('inspector')
  await site('api.openai.com').click()
  await button('Preview edits').click()
  await page.getByText(/Exact entries ·/).click()
  await page.getByText('+ Block www.new.example').waitFor()
  assert.deepEqual(await preferences(), file.settings)
  await shot('inspector-preview')
  await button('Save draft edits').click()
  assert.deepEqual((await preferences()).blockDomains, [
    'example.test',
    'new.example',
  ])
  assert.deepEqual((await preferences()).mustBlock, file.settings.mustBlock)
  await button('Review installation').click()
  await review.getByText('new.example', { exact: true }).waitFor()
  await button('Close review').click()
  await button('Undo draft edit').click()
  assert.deepEqual(await preferences(), file.settings)
  assert.equal(
    (await page.evaluate(() => window.aegisDesktop.getStatus())).revision,
    active.revision,
  )
  assert.equal(await page.locator('.si-success').count(), 0)
  await select('new.example').check()
  await button('Preview edits').click()
  const altered = await changeOutsideApp([
    ...active.domains.filter((name) => name !== 'openai.com'),
    'chatgpt.com',
  ])
  await page.getByText(/The hosts file changed. Check status/).waitFor()
  assert.equal(await button('Save draft edits').count(), 0)
  assert.ok(await button('Save counts').isDisabled())
  await button('Clear list').click()
  assert.equal(await addresses.inputValue(), '')
  await button('Diagnostics').click()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(760, 620),
  )
  await page.waitForFunction(() => window.innerWidth <= 760)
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
  await button('Spaces').click()
  await button('Try Studio').waitFor()
  await button('Protection').click()
  await page.getByText('Installed rules changed', { exact: true }).waitFor()
  await button('Review repair').click()
  await review.getByText('Restore confirmed rules').waitFor()
  await button('Close review').click()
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
  // A later status read invalidates the proposed installation diff even if
  // the local draft stayed untouched. A review never adjusts installed rules.
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(760, 620),
  )
  await page.waitForFunction(() => window.innerWidth <= 760)
  await button('Guided setup').click()
  await fit()
  await button('Choose sites').click()
  await fit()
  await block.fill('a'.repeat(60) + '.' + 'b'.repeat(47) + '.example')
  await button('Review draft').click()
  await button('Preview fixes').click()
  await fit()
  await changeOutsideApp([...active.domains, 'changed-again.example'])
  await page.getByText(/installed rules changed. Go back/).waitFor()
  assert.ok(await button('Save draft').isDisabled())
  assert.equal(await button('Save and review installation').count(), 0)
  await button('Edit sites').click()
  await button('Review draft').click()
  await button('Preview fixes').click()
  await button('Save draft').click()
  assert.equal(
    (
      await page.evaluate(() => window.aegisDesktop.getStatus())
    ).domains.includes('changed-again.example'),
    true,
  )
  await button('Undo draft edit').click()
  assert.deepEqual(await preferences(), file.settings)
  await button('Recovery').click()
  await button('Forget snapshot').click()
  assert.equal(
    await page.evaluate(() =>
      localStorage.getItem('aegis.desktop.recovery.v1'),
    ),
    null,
  )
  await button('Protection').click()
  await button('Turn off protection').click()
  await button('Remove installed rules').click()
  await page.getByText('Protection is off', { exact: true }).waitFor()
  assert.deepEqual(await preferences(), file.settings)
  assert.deepEqual(errors, [])
  console.log(
    'Desktop demo passed Spaces, reviewed schedule snapshots, portable file exchange, local check preservation, protection guidance, reviewed fixes, history jumps, saved drafts, reviewed removal, private site inspection, scoped fixes, stale results, guided setup, service search, draft redo, stale setup, local library, JSON import/export, conflict, stale edit, readback, draft undo, recovery, automatic refresh, drift detection, summary privacy and manual repair.',
  )
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true })
}
