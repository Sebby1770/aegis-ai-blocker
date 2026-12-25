// Isolated client contract test. Vite injects a synthetic account here only.
// Real SQL, signed device requests and authorization are exercised separately.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: '127.0.0.1', port: 0, hmr: false },
  define: { 'import.meta.env.VITE_AEGIS_PILOT_ENABLED': '"true"' },
  plugins: [
    {
      name: 'fixture-auth',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('/src/lib/supabase.ts'))
          return `
      export const isSupabaseConfigured=true
      export async function getSupabase(){
        return {auth:{
          onAuthStateChange(notify){
            const session={access_token:'fixture',user:{id:'test',email:'test@example.invalid'}}
            let subscribed=true
            queueMicrotask(()=>{if(subscribed)notify('INITIAL_SESSION',session)})
            return {data:{subscription:{unsubscribe(){subscribed=false}}}}
          }
        }}
      }`
      },
    },
  ],
})
await server.listen()
const browser = await chromium.launch()
try {
  const root = server.resolvedUrls.local[0]
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const state = { paused: false, revision: 0, devices: [] }
  let backup,
    saved,
    historyReads = 0
  const profile = {
    id: randomUUID(),
    label: 'Preview profile',
    desired: null,
    approval: 'aabbccdd',
    adapter: null,
    result: null,
    digest: null,
    checkedAt: null,
    observedAt: null,
    stale: true,
  }
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const action = req.postDataJSON()
    if (
      req.headers().authorization !== 'Bearer fixture' ||
      req.postData()?.includes('private-fixture')
    )
      errors.push('Incorrect authorization or local requirement leak')
    if (url.pathname === '/api/entitlement') return route.fulfill({ json: { licensed: false } })
    if (url.pathname === '/api/policy-history') {
      if (url.searchParams.get('v') !== '2') errors.push('Unexpected history version')
      if (action?.action === 'save')
        saved = { id: action.requestId, createdAt: new Date().toISOString(), name: action.name }
      if (url.searchParams.has('id')) {
        historyReads++
        return route.fulfill({ json: { entry: { ...saved, backup } } })
      }
      return route.fulfill({ json: { entries: saved ? [saved] : [], nextCursor: null } })
    }
    if (action.action === 'pair') state.devices = [profile]
    if (action.action === 'publish') {
      backup = action.backup
      state.revision++
    }
    if (action.action === 'assign') {
      profile.desired = state.revision
      profile.result = 'pending'
    }
    if (action.action === 'pause') state.paused = true
    if (action.action === 'resume') state.paused = false
    if (action.action === 'revoke') state.devices = []
    if (action.action === 'read') return route.fulfill({ json: { backup } })
    return route.fulfill({ json: state })
  })
  await page.addInitScript(() =>
    localStorage.setItem(
      'aegis.rules.v2',
      JSON.stringify({ mustWork: ['private-fixture.example'] }),
    ),
  )
  await page.goto(root + 'app/pilot')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const see = (text) => page.getByText(text, { exact: false }).first().waitFor()
  await click('Load pilot')
  await page.getByLabel('Browser label').fill(profile.label)
  await page.getByLabel('Pairing code').fill('a'.repeat(32))
  await click('Pair browser')
  await see(profile.approval)
  profile.approval = null
  await click('Refresh')
  await page.locator('summary').filter({ hasText: 'Review and publish' }).click()
  await click('Publish revision 1')
  await page.getByLabel(profile.label).check()
  await click('Assign to selected browsers (1)')
  await see('Expansion on hold')
  await click('Pause rollout')
  await see('Revision 1 · Paused')
  await click('Resume')
  await click('Compare with draft')
  await see('Review before restoring')
  await mkdir('output/proof', { recursive: true })
  await page.screenshot({ path: 'output/proof/pilot-fixture.png' })
  await page.locator('summary').filter({ hasText: 'Revoke' }).click()
  await click('Confirm revocation')
  await see('Paired browsers · 0')
  await page.getByRole('link', { name: 'Library', exact: true }).click()
  await click('Account')
  await page.getByLabel('Name this copy').fill('Reviewed policy')
  await page.getByRole('checkbox').check()
  await click('Save')
  await see('Reviewed policy')
  assert.equal(historyReads, 0)
  await click('Review')
  await see('Review before restoring')
  assert.equal(historyReads, 1)
  assert.deepEqual(errors, [])
  console.log('Passed pilot owner and history v2 UI against isolated API fixtures.')
} finally {
  await browser.close()
  await server.close()
}
