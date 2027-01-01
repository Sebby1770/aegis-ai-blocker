import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// Exercise real history, account reviews, approval, fetch and cancellation without
// credentials, a cloud backend, or a separate build of the application.
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  plugins: [
    {
      name: 'library-test-session',
      enforce: 'pre',
      transform(_code, id) {
        if (!id.endsWith('/src/lib/saas.tsx')) return
        return `
        import { SaasContext } from './saas-context'
        const value = {
          session: { user: { id: 'fixture' }, access_token: 'fixture' },
          configured: true, userEmail: 'test@example.com', licensed: true, showToast() {},
        }
        export function SaasProvider({ children }) {
          return <SaasContext.Provider value={value}>{children}</SaasContext.Provider>
        }
      `
      },
    },
  ],
})
await server.listen()
const root = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const pack = JSON.parse(await readFile('src/data/ai-services.json', 'utf8'))
const copy = {
  id: '6b19c75b-d450-4b1a-9559-48ded796f196',
  name: 'Saved',
  createdAt: new Date().toISOString(),
}
const release = Promise.withResolvers()
const releaseKit = Promise.withResolvers()
const kitRequests = []
const fileNames = { adguard: 'adguard.txt', safari: 'safari.json' }
const selected = Object.keys(fileNames)
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const uploads = []
const errors = []
const downloads = []
let exportsRequested = 0
try {
  const { resolveRules, buildExport, exportLabels } =
    await server.ssrLoadModule('/src/lib/blocklists.ts')
  const { buildKit, buildInventory, inventoryBytes } =
    await server.ssrLoadModule('/src/lib/export-kit.ts')
  const page = await browser.newPage({ timezoneId: 'America/Los_Angeles' })
  let expectedKit
  const inspectKit = async (file) => {
    assert.equal(file.suggestedFilename(), 'aegis-rules.zip')
    const bytes = await readFile(await file.path())
    assert.deepEqual(bytes, expectedKit)
    const members = unzipSync(bytes)
    assert.deepEqual(Object.keys(members), [
      ...Object.values(fileNames),
      'manifest.json',
      'SHA256SUMS.txt',
    ])
    const { blocked, allowed } = resolveRules(copy.backup.settings)
    const files = selected.map((format) => {
      const name = fileNames[format]
      const expected = Buffer.from(buildExport(format, blocked, allowed))
      assert.deepEqual(Buffer.from(members[name]), expected)
      return { format, name, bytes: expected.length, sha256: digest(expected) }
    })
    assert.deepEqual(JSON.parse(strFromU8(members['manifest.json'])), {
      schema: 1,
      packVersion: pack.version,
      files,
    })
    assert.equal(
      strFromU8(members['SHA256SUMS.txt']),
      files.map((file) => file.sha256 + '  ' + file.name + '\n').join(''),
    )
  }
  page.setDefaultTimeout(8000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('download', (file) => downloads.push(file.suggestedFilename()))
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.href.startsWith(root)) return route.abort()
    if (url.pathname === '/api/policy-history') {
      if (request.method() === 'POST') {
        uploads.push(request.postDataJSON())
        if (uploads.length === 1) return route.fulfill({ status: 503 })
      }
      return route.fulfill({
        json: url.searchParams.has('id') ? { entry: copy } : { entries: [copy] },
      })
    }
    if (url.pathname === '/api/export') {
      if (url.searchParams.has('inventory')) {
        const body = Buffer.from(
          inventoryBytes(await buildInventory(resolveRules(copy.backup.settings))),
        )
        const etag = '"' + digest(body) + '"'
        assert.deepEqual(
          [...url.searchParams],
          [
            ['policyId', copy.id],
            ['inventory', '1'],
          ],
        )
        assert.equal(request.method(), 'GET')
        assert.equal(request.postData(), null)
        assert.equal(request.headers().authorization, 'Bearer fixture')
        assert.equal(request.headers()['if-match'], etag)
        return route.fulfill({
          headers: {
            'Content-Type': 'application/json',
            'X-Rule-Pack-Version': pack.version,
            ETag: etag,
          },
          body,
        })
      }
      if (url.searchParams.has('kit')) {
        kitRequests.push(request)
        const body = Buffer.from(expectedKit)
        // Preserve the expected tag even when returning a same-size, altered response.
        if (kitRequests.length === 1) body[body.length - 1] ^= 1
        if (kitRequests.length === 3) {
          await releaseKit.promise
          return route.abort()
        }
        return route.fulfill({
          headers: {
            'Content-Type': 'application/zip',
            'X-Rule-Pack-Version': pack.version,
            ETag: '"' + digest(expectedKit) + '"',
          },
          body,
        })
      }
      exportsRequested++
      await release.promise
      return route.abort()
    }
    if (url.pathname.startsWith('/api/')) throw Error('Unexpected request ' + url.pathname)
    return route.continue()
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const see = (text) => page.getByText(text, { exact: false }).first().waitFor()
  const settings = async () => {
    await page.locator('[data-draft-status="saved"]').waitFor()
    return page.evaluate(() => JSON.parse(localStorage.getItem('aegis.rules.v2')))
  }
  await page.goto(root + 'app/impact')
  await page.getByLabel('Website to review').fill('api.openai.com')
  copy.backup = {
    kind: 'aegis-policy',
    version: 1,
    createdAt: copy.createdAt,
    rulePackVersion: pack.version,
    // Distinguish the saved copy from the current draft.
    settings: { ...(await settings()), blockDomains: ['archive-only.example'] },
  }
  expectedKit = Buffer.from((await buildKit(resolveRules(copy.backup.settings), selected)).bytes)
  await click('Add check')
  await click('Review allow exception')
  await click('Approve change')
  await page.getByRole('link', { name: 'Library', exact: true }).click()
  await click('Account')
  const name = page.getByLabel('Name this copy')
  const consent = page.getByRole('checkbox', { name: /Save the name/ })
  await name.fill('Original')
  await consent.check()
  await name.fill('Renamed')
  assert.ok(await button('Save').isDisabled())
  await consent.check()
  await click('Save')
  await button('Retry').waitFor()
  await consent.uncheck()
  assert.ok(await button('Retry').isDisabled())
  await consent.check()
  assert.ok(await button('Retry').isEnabled())
  await click('Undo edit') // Remove the approved exception.
  await consent.check()
  assert.ok(
    await button('Retry').isDisabled(),
    'Approving new fields must not authorize a stale payload',
  )
  await click('Redo edit')
  await consent.check()
  await click('Retry')
  await page.locator('.library-list[aria-busy=false]').waitFor()
  assert.equal(uploads.length, 2)
  assert.deepEqual(uploads[1], uploads[0])
  assert.equal(uploads[0].name, 'Renamed')
  assert.deepEqual(uploads[0].backup.settings.allowDomains, ['api.openai.com'])
  assert.doesNotMatch(JSON.stringify(uploads[0]), /mustWork|mustBlock/)

  await click('Undo edit') // Remove the exception.
  await click('Undo edit') // Remove the private check.
  await click('Review')
  const openKit = () => page.getByText('Download multiple formats', { exact: true }).click()
  const formatBox = (format) =>
    page.getByRole('checkbox', { name: exportLabels[format], exact: true })
  await openKit()
  for (const format of ['plain', 'dnsmasq', 'hosts']) await formatBox(format).uncheck()
  const downloadKit = () => click('Verify and download ZIP (2)')
  await downloadKit()
  await see('The server copy differs from your review')
  assert.deepEqual(downloads, [])
  const [verified] = await Promise.all([page.waitForEvent('download'), downloadKit()])
  await see('Verified and downloaded 2 rule files')
  await inspectKit(verified)
  await page.getByText('Check multiple rule files', { exact: true }).click()
  const altered = Buffer.from(expectedKit)
  altered[2] ^= 1
  await page.getByLabel('Rule files to verify').setInputFiles([
    { name: 'private-1.zip', mimeType: 'application/zip', buffer: altered },
    { name: 'private-2.dat', mimeType: 'application/octet-stream', buffer: expectedKit },
  ])
  await see('1 of 2 files match')
  await see('ZIP · Matches')
  await see('No matching file')
  // A private check can change eligibility without changing the archive fingerprint.
  await Promise.all([page.waitForRequest('**/api/export?*'), downloadKit()])
  await click('Redo edit')
  await see('The draft or account changed')
  releaseKit.resolve()
  assert.ok(await button('Verify and download ZIP (0)').isDisabled())
  for (const format of Object.keys(exportLabels)) {
    assert.ok(await formatBox(format).isDisabled())
    assert.ok(!(await formatBox(format).isChecked()))
  }
  assert.equal(kitRequests.length, 3)
  for (const request of kitRequests) {
    assert.equal(request.method(), 'GET')
    assert.deepEqual(
      [...new URL(request.url()).searchParams],
      [
        ['policyId', copy.id],
        ['kit', selected.join(',')],
      ],
    )
    assert.equal(request.headers().authorization, 'Bearer fixture')
    assert.equal(request.headers()['if-match'], '"' + digest(expectedKit) + '"')
    assert.equal(request.postData(), null)
  }
  await click('Undo edit')
  const download = () => page.locator('.library-export').click()
  await Promise.all([page.waitForRequest('**/api/export?*'), download()])
  await click('Redo edit') // Restore the conflicting check while the export is pending.
  await see('Local checks changed')
  release.resolve()
  await download()
  await see('Your local requirements conflict')
  assert.equal(exportsRequested, 1)
  await click('Restore this policy')
  assert.deepEqual((await settings()).mustWork, ['api.openai.com'])
  assert.deepEqual(downloads, ['aegis-rules.zip'])

  // A child of a blocked site is covered by subdomain-aware formats. Exact
  // hosts cannot block this child, and plain/DNS exports cannot confirm it.
  await page.evaluate(() => {
    const key = 'aegis.rules.v2'
    const rules = JSON.parse(localStorage.getItem(key))
    localStorage.setItem(
      key,
      JSON.stringify({
        ...rules,
        mustWork: ['private.example'],
        mustBlock: ['private.chatgpt.com'],
      }),
    )
  })
  await page.goto(root + 'app/blocklists')
  await openKit()
  for (const format of ['hosts', 'plain', 'dnsmasq']) {
    assert.ok(await formatBox(format).isDisabled())
    assert.ok(!(await formatBox(format).isChecked()))
  }
  for (const format of selected) assert.ok(await formatBox(format).isChecked())
  const [local] = await Promise.all([page.waitForEvent('download'), click('Download ZIP (2)')])
  await inspectKit(local)
  assert.equal(kitRequests.length, 3, 'Local ZIP generation must stay in the browser')
  assert.equal(exportsRequested, 1)
  assert.deepEqual(downloads, ['aegis-rules.zip', 'aegis-rules.zip'])
  // Reuse the authenticated fixture. Week saves must never contain sites,
  // and an account conflict must leave the tab draft intact.
  let revision = 0,
    savedWeek = null,
    reads = 0
  const edits = []
  await page.route('**/api/week-plan', async (route) => {
    const req = route.request()
    assert.equal(req.headers().authorization, 'Bearer fixture')
    if (req.method() === 'GET') reads++
    else {
      const body = req.postDataJSON()
      edits.push(body)
      if (body.base !== revision)
        return route.fulfill({ status: 409, json: { error: 'revision_conflict' } })
      revision++
      savedWeek = body.plan ?? null
    }
    return route.fulfill({
      json: { revision, updatedAt: revision ? new Date().toISOString() : null, plan: savedWeek },
    })
  })
  await page.goto(root + 'app/week')
  await page.getByLabel('Site to preview').fill('private-week.example')
  await click('Account copy')
  assert.equal(reads, 0)
  await click('Check account')
  await click('Save a copy')
  assert.equal(edits.length, 0)
  await click('Confirm save')
  await see('Week saved to your account.')
  assert.equal(edits[0].plan.windows.length, 4)
  assert.doesNotMatch(JSON.stringify(edits), /private|mustWork|secret|allowDomains/)
  await click('Close dialog')
  await click('Choose a week template')
  await click('Evenings')
  await click('Use this week')
  await click('Account copy')
  await click('Check account')
  await click('Replace copy')
  revision++
  await click('Confirm save')
  await see('Another device changed')
  await click('Check account')
  await click('Use in this tab')
  await page.getByText('Account week', { exact: true }).waitFor()
  await click('Undo week edit')
  await page.getByText('Evenings', { exact: true }).waitFor()
  await click('Account copy')
  await click('Check account')
  await click('Delete copy')
  await click('Confirm deletion')
  await see('Week removed from your account.')
  assert.equal(savedWeek, null)
  assert.deepEqual(edits[2], { action: 'delete', base: 2 })
  await click('Close dialog')
  await page.getByText('Evenings', { exact: true }).waitFor()
  console.log(
    'Confirmed explicit week backups, privacy, stale revision recovery, undo and deletion.',
  )
  let savedSpace=null,spaceRevision=0
  const spaceCalls=[]
  await page.route('**/api/spaces', async route=>{
    const request=route.request()
    assert.equal(request.headers().authorization,'Bearer fixture')
    const body=request.postDataJSON()
    spaceCalls.push(body)
    const updatedAt=new Date().toISOString()
    if(!body) return route.fulfill({json:{slots:spaceRevision?[{
     slot:1,revision:spaceRevision,name:savedSpace?.name??null,pack:savedSpace?.policy.rulePackVersion??null,updatedAt
    }]:[]}})
    if(body.action==='compare'){
      assert.deepEqual(Object.keys(body).sort(),['action','refs'])
      assert.deepEqual(body.refs,[{slot:1,base:body.refs[0].base}])
      if(body.refs[0].base!==spaceRevision)return route.fulfill({status:409,json:{error:'revision_conflict'}})
      return route.fulfill({json:{records:[{slot:1,revision:spaceRevision,updatedAt,document:savedSpace}]}})
    }
    if(body.base!==spaceRevision)return route.fulfill({status:409,json:{error:'revision_conflict'}})
    if(body.action!=='open'){
     spaceRevision++
     savedSpace=body.document??null
    }
    return route.fulfill({json:{slot:1,revision:spaceRevision,updatedAt,document:savedSpace}})
  })
  await page.goto(root+'app/spaces')
  await page.getByLabel('Website to compare').fill('https://secret-space.test/path')
  await click('Saved spaces')
  assert.equal(spaceCalls.length,0)
  const shelf=page.getByRole('dialog')
  const inShelf=name=>shelf.getByRole('button',{name,exact:true}).click()
  await inShelf('Account')
  await inShelf('Save Studio here')
  await shelf.getByLabel('Space name').fill('Studio copy')
  assert.deepEqual(spaceCalls,[null])
  await inShelf('Confirm save')
  await shelf.getByText('Studio copy',{exact:true}).waitFor()
  assert.equal(savedSpace.week.windows.length,4)
  assert.doesNotMatch(JSON.stringify(spaceCalls), /secret-space|mustWork|mustBlock/)
  await inShelf('Replace')
  spaceRevision++
  await inShelf('Confirm replacement')
  await shelf.getByRole('alert').filter({hasText:'Another tab or device'}).waitFor()
  await inShelf('Refresh saved spaces')
  await inShelf('Preview')
  await see('Previewing Studio copy.')
  const oldCalls=spaceCalls.length
  await click('Find time')
  await page.getByRole('textbox',{name:'Keep available'}).fill('private-search.test')
  await click('Compare saved Spaces')
  await see('No saved spaces here yet.')
  assert.equal(spaceCalls.length,oldCalls)
  await inShelf('Account')
  await shelf.getByRole('checkbox',{name:/Studio copy/}).waitFor()
  spaceRevision++
  await inShelf('Compare selected (1)')
  await shelf.getByRole('alert').filter({hasText:'Another tab or device'}).waitFor()
  await inShelf('Refresh list')
  await inShelf('Compare selected (1)')
  await page.locator('.tf-compare').getByText('1 · Studio copy',{exact:true}).waitFor()
  assert.deepEqual(spaceCalls.at(-1),{action:'compare',refs:[{slot:1,base:spaceRevision}]})
  assert.doesNotMatch(JSON.stringify(spaceCalls), /private-search|secret-space|mustWork|mustBlock/)
  await click('Clear comparison')
  await click('Back to Spaces')
  await click('Saved spaces')
  await inShelf('Account')
  await inShelf('Delete Studio copy')
  await inShelf('Confirm deletion')
  await shelf.getByText('No saved spaces here yet.').waitFor()
  assert.equal(savedSpace,null)
  await inShelf('Close dialog')
  console.log('Account spaces passed explicit save, no checks uploaded, conflict, refresh, open and deletion.')
  assert.deepEqual(errors, [])
  console.log(
    'Passed account approval, idempotent retry, verified account and local ZIPs, format eligibility, download cancellation and private check preservation.',
  )
} finally {
  releaseKit.resolve()
  release.resolve()
  await browser.close()
  await server.close()
}
