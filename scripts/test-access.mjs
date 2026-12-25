// Real auth client with a local transport fixture. No sign-in email is sent.
import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  envDir: false,
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://account.example.test'),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('fixture-only'),
  },
})
await server.listen()
const root = server.resolvedUrls.local[0]
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  page.setDefaultTimeout(11000)
  const errors = [],
    calls = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const r = route.request()
    if (r.url().startsWith(root)) return route.continue()
    if (r.url().startsWith('https://account.example.test/auth/v1/otp?') && r.method() === 'POST') {
      calls.push(r.postDataJSON())
      return route.fulfill({ json: {} })
    }
    errors.push(r.url())
    return route.abort()
  })
  await page.goto(root + 'app/account')
  await page.getByPlaceholder('you@example.com').fill('demo@example.test')
  await page.getByRole('button', { name: 'Send sign-in link' }).click()
  await page.getByText('Check your email for the sign-in link').waitFor()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].email, 'demo@example.test')
  await page.evaluate(() => sessionStorage.setItem('aegis.guest', '1'))
  await page.reload()
  await page.getByText('Guest · temporary session').first().waitFor()
  assert.equal(await page.getByRole('button', { name: 'Send sign-in link' }).count(), 0)
  assert.ok(
    await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .every((r) => !r.name.includes('supabase_supabase-js')),
    ),
  )
  assert.deepEqual(errors, [])
  console.log('Configured sign-in and guest isolation passed using a local auth fixture.')
} finally {
  await browser.close()
  await server.close()
}
