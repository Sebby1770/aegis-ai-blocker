// See docs/backend-pilot.md for local-only prerequisites. No linked project is used.
import { chromium } from 'playwright'
import { createServer as http } from 'node:http'
import { createServer as vite } from 'vite'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import EmbeddedPostgres from '../../output/pg-test/node_modules/embedded-postgres/dist/index.js'
import { readFileSync, readdirSync } from 'node:fs'
import pack from '../../extension/rules/pack.json' with { type: 'json' }
function spaceFixture(week) {
  const normal=pack.policies.find(p=>p.id==='focus')
  return {kind:'aegis-space',version:1,name:'Work',week,policy:{
      kind:'aegis-policy',version:1,rulePackVersion:pack.version,createdAt:new Date().toISOString(),
      settings:{activePolicyId:normal.id,strictMode:normal.strict,exportFormat:'hosts',allowDomains:['private.example'],
        blockDomains:[],enabledCategories:Object.fromEntries(pack.services.map(s=>[s.category,normal.block.includes(s.category)]))}}}
}
async function compareSpaces(client, user, refs) {
  const result = await client.query('select public.compare_spaces($1,$2) body', [
    user,
    JSON.stringify(refs),
  ])
  return result.rows[0].body
}

async function test(pg, db) {
  const owner = randomUUID(),
    ext = resolve('extension'),
    clients = []
  await db.query('insert into auth.users(id) values ($1)', [owner])
  const payment = {
    userId: owner,
    intent: 'pi_race',
    action: 'active',
    session: 'cs_race',
    amount: 100,
    created: 12345,
  }
  try {
    for (let i = 0; i < 12; i++) {
      let c = pg.getPgClient('postgres', '127.0.0.1')
      await c.connect()
      clients.push(c)
    }
    const week = (start) => ({
      kind: 'aegis-week', version: 1, rulePackVersion: pack.version,
      windows: [{days: [1, 2], start, end:'16:00', policyId:'focus'}],
    })
    const manage = async (client, command, user = owner) =>
      (await client.query('select public.manage_week_plan($1,$2) body',[user, command])).rows[0].body
    const spaces = async(client,cmd,user=owner) =>
      (await client.query('select public.manage_space($1,$2) body',[user,cmd])).rows[0].body
    const document=spaceFixture(week('09:00'))
    const writeSpace={action:'save',slot:1,base:0,document}
    const writes=clients.map((_,index)=>({...writeSpace,document:{...document,name:'Work '+index}}))
    const saved=await Promise.all(clients.map((client,i)=>spaces(client,writes[i])))
    const success=saved.findIndex(result=>result.revision===1)
    assert.ok(success>=0)
    assert.equal(saved.filter(result=>result.error==='revision_conflict').length,11)
    assert.deepEqual(await spaces(db,writes[success]),saved[success])
    const listing=await spaces(db,{action:'list'})
    assert.equal(listing.slots.length,1)
    assert.doesNotMatch(JSON.stringify(listing), /private|09:00|allowDomains|document|settings/)
    assert.deepEqual(await spaces(db,{action:'list'},randomUUID()),{slots:[]})
    const openSpace={action:'open',slot:1,base:1}
    assert.deepEqual(await spaces(db,openSpace),saved[success])
    assert.equal((await spaces(db,openSpace,randomUUID())).error,'revision_conflict')
    const second = await spaces(db, { ...writeSpace, slot: 2 })
    const refs = [{ slot: 2, base: 1 }, { slot: 1, base: 1 }]
    const snapshot = { records: [second, saved[success]] }
    const conflict = { error: 'revision_conflict' }
    const compare = (items, user = owner) => compareSpaces(db, user, items)
    assert.deepEqual(await compare(refs), snapshot)
    assert.deepEqual(await compare(refs, randomUUID()), conflict)
    assert.deepEqual(await compare([refs[0], { slot: 6, base: 1 }]), conflict)
    assert.deepEqual(await compare([refs[0], { slot: 1, base: 2 }]), conflict)
    for (const invalid of [
      null, {}, [], [null], [refs[0], refs[0]], [{ slot: 0, base: 1 }],
      [{ slot: 1, base: 0 }], [{ slot: '1', base: 1 }],
      [{ slot: 1, base: 2147483648 }], [{ ...refs[0], extra: 'data' }],
    ]) await assert.rejects(compare(invalid), /invalid space selection/)
    await db.query('set role service_role')
    try {
      assert.deepEqual(await compare(refs), snapshot)
      await assert.rejects(db.query('select * from public.space_slots'), /permission denied/)
    } finally {
      await db.query('reset role')
    }

    // A reader sees both committed versions while another session is replacing
    // a slot. After that commit, the original selection must fail as a whole.
    await clients[0].query('begin')
    let revised
    try {
      revised = await spaces(clients[0], {
        ...writeSpace, slot: 2, base: 1, document: { ...document, name: 'Edited' },
      })
      assert.deepEqual(await compare(refs), snapshot)
      await clients[0].query('commit')
    } catch (error) {
      await clients[0].query('rollback')
      throw error
    }
    assert.deepEqual(await compare(refs), conflict)
    const currentRefs = [{ slot: 2, base: 2 }, refs[1]]
    assert.deepEqual(await compare(currentRefs), { records: [revised, saved[success]] })
    const rmSpace={action:'delete',slot:1,base:1}
    const removed=await spaces(db,rmSpace)
    assert.equal(removed.document,null)
    assert.deepEqual(await compare(currentRefs), conflict)
    assert.deepEqual(await compare([currentRefs[0], { slot: 1, base: 2 }]), conflict)
    console.log('Space comparisons passed ordered snapshots, concurrent replacement, deletion and isolation')
    assert.deepEqual(await spaces(db,rmSpace),removed)
    assert.equal((await spaces(db,writes[success])).error,'revision_conflict')
    assert.equal((await spaces(db,openSpace)).error,'revision_conflict')
    assert.equal((await spaces(db,{action:'list'})).slots[0].name,null)
    await assert.rejects(spaces(db,{...writeSpace,slot:7}), /invalid slot/)
    const privateCopy=structuredClone(writeSpace)
    privateCopy.slot=3
    privateCopy.document.policy.settings.mustWork=['private.example']
    await assert.rejects(spaces(db,privateCopy), /check constraint/)
    console.log('Space slots passed 12 competing writes, private listing, retries, stale reads, deletion and isolation')
    const saves = clients.map((_, i) => ({action:'save', base:0, plan:week('09:' + String(i).padStart(2,'0'))}))
    const results = await Promise.all(clients.map((client,i) => manage(client,saves[i])))
    const winner = results.findIndex(v=>v.revision===1)
    assert.ok(winner >= 0)
    assert.equal(results.filter(v=>v.error==='revision_conflict').length,11)
    assert.deepEqual(await manage(db,saves[winner]),results[winner])
    assert.deepEqual(await manage(db,{action:'read'},randomUUID()),{revision:0,updatedAt:null,plan:null})
    assert.deepEqual(await manage(db,{action:'read'}),results[winner])
    const cleared = await manage(db,{action:'delete',base:1})
    assert.equal(cleared.plan,null)
    assert.equal(cleared.revision,2)
    assert.deepEqual(await manage(db,{action:'delete',base:1}),cleared)
    assert.equal((await manage(db,saves[winner])).error,'revision_conflict')
    for(const role of ['anon','authenticated']) {
      await db.query('set role ' + role)
      try {
        await assert.rejects(spaces(db,{action:'list'}),/permission denied/)
        await assert.rejects(compare(refs), /permission denied/)
        await assert.rejects(db.query('select * from public.space_slots'),/permission denied/)
        await assert.rejects(manage(db,{action:'read'}), /permission denied/)
        await assert.rejects(db.query('select * from public.week_plans'), /permission denied/)
      } finally { await db.query('reset role') }
    }
    console.log('Concurrent weekly schedules, retries, stale saves after deletion and account isolation passed')
    const outcomes = await Promise.all(
      clients.map((c, i) =>
        c.query('select public.apply_payment_event($1,$2,$3) ok', [
          i === 4 ? 'evt_rev' : 'evt_paid',
          i === 4 ? 'refunded' : 'paid',
          i === 4 ? { intent: 'pi_race', action: 'refunded' } : payment,
        ]),
      ),
    )
    assert.equal(outcomes.filter((e) => e.rows[0].ok).length, 2)
    assert.equal(
      (
        await db.query(
          "select count(*) n from lifetime_licenses where payment_intent='pi_race' and status='active'",
        )
      ).rows[0].n,
      '0',
    )
    console.log('12 simultaneous Stripe deliveries converge')
    const publication = await Promise.all(
      clients.map((c) =>
        c.query('select public.pilot_owner($1,$2) state', [
          owner,
          { action: 'publish', operationId: randomUUID(), base: 0, backup: { settings: {} } },
        ]),
      ),
    )
    assert.equal(publication.filter((q) => q.rows[0].state.error === 'revision_conflict').length, 11)
    console.log('12 simultaneous revision writers, 1 winner')
    await db.query('select public.pilot_owner($1,$2)', [owner, { action: 'erase' }])
  } finally {
    await Promise.all(clients.map((c) => c.end()))
  }
  // Only the auth and PostgREST transport are simulated. The real Vite
  // API validates browser signatures and PostgreSQL runs each RPC.
  const server = http(async (req, res) => {
    const send = (x) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(x))
    }
    try {
      if (req.url === '/auth/v1/user' && req.headers.authorization === 'Bearer fixture')
        return send({ id: owner, aud: 'authenticated' })
      let raw = ''
      for await (const chunk of req) raw += chunk
      const args = JSON.parse(raw)
      if (req.url.endsWith('/consume_rate_limit'))
        return send(
          (
            await db.query('select public.consume_rate_limit($1,$2,$3) body', [
              args.p_key,
              args.p_limit,
              args.p_window_seconds,
            ])
          ).rows[0].body,
        )
      if (req.url.endsWith('/compare_spaces'))
        return send(await compareSpaces(db, args.p_user_id, args.p_refs))
      if (req.url.endsWith('/manage_space'))
        return send((await db.query('select public.manage_space($1,$2) body',[args.p_user_id,args.p_command])).rows[0].body)
      if (req.url.endsWith('/manage_week_plan'))
        return send((await db.query('select public.manage_week_plan($1,$2) body',[args.p_user_id,args.p_command])).rows[0].body)
      if (req.url.endsWith('/pilot_device'))
        return send(
          (await db.query('select public.pilot_device($1,$2) body', [args.p_key, args.p_command])).rows[0].body,
        )
      if (req.url.endsWith('/pilot_owner'))
        return send(
          (await db.query('select public.pilot_owner($1,$2) body', [args.p_user_id, args.p_command])).rows[0].body,
        )
      throw new Error(req.url)
    } catch (e) {
      console.error(e.message)
      res.statusCode = 500
      send({ error: 'route' })
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let ctx, app
  try {
    ctx = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext, '--disable-background-networking'],
    })
    const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 12000 }))
    const origin = 'chrome-extension://' + new URL(worker.url()).host
    Object.assign(process.env, {
      AEGIS_PILOT_ENABLED: 'true',
      AEGIS_EXTENSION_ORIGIN: origin,
      SUPABASE_URL: 'http://127.0.0.1:' + server.address().port,
      SUPABASE_SECRET_KEY: 'fixture',
      SUPABASE_PUBLISHABLE_KEY: 'fixture',
    })
    app = await vite({
      envDir: false,
      server: { port: 55905, host: '127.0.0.1', strictPort: true },
      logLevel: 'error',
    })
    await app.listen()
    const base = 'http://127.0.0.1:55905'
    const weekRequest = (body) => fetch(base + '/api/week-plan',{
      headers:{authorization:'Bearer fixture','content-type':'application/json'},
      ...(body && {method:'POST',body:JSON.stringify(body)}),
    })
    const current = await (await weekRequest()).json()
    assert.equal(current.revision,2)
    const save = {action:'save',base:2,plan:{kind:'aegis-week',version:1,rulePackVersion:pack.version,
      windows:[{days:[1],start:'22:00',end:'03:00',policyId:'focus'}]}}
    assert.equal((await weekRequest(save)).status,200)
    assert.deepEqual((await (await weekRequest()).json()).plan,save.plan)
    assert.equal((await weekRequest({action:'delete',base:2})).status,409)
    assert.equal((await weekRequest({action:'delete',base:3})).status,200)
    console.log('Week plan API read, save, stale delete, delete passed against PostgreSQL')
    const spaceRequest = body => fetch(base + '/api/spaces',{
      headers:{authorization:'Bearer fixture','content-type':'application/json'},
      ...(body && {method:'POST',body:JSON.stringify(body)}),
    })
    const spaceDoc=spaceFixture(save.plan)
    const saveSpace={action:'save',base:0,slot:4,document:spaceDoc}
    assert.equal((await spaceRequest(saveSpace)).status,200)
    assert.equal((await spaceRequest(saveSpace)).status,200)
    const summary=await (await spaceRequest()).json()
    assert.equal(summary.slots.at(-1).name,'Work')
    assert.doesNotMatch(JSON.stringify(summary),/private|windows/)
    assert.deepEqual((await (await spaceRequest({action:'open',slot:4,base:1})).json()).document,spaceDoc)
    const compare = { action: 'compare', refs: [{ slot: 4, base: 1 }, { slot: 2, base: 2 }] }
    const comparison = await spaceRequest(compare)
    assert.equal(comparison.status, 200)
    assert.equal(comparison.headers.get('cache-control'), 'no-store')
    assert.deepEqual(
      (await comparison.json()).records.map(entry => [entry.slot, entry.revision, entry.document.name]),
      [[4, 1, 'Work'], [2, 2, 'Edited']],
    )
    assert.equal((await spaceRequest({action:'delete',slot:4,base:0})).status,409)
    assert.equal((await spaceRequest({action:'delete',slot:4,base:1})).status,200)
    assert.equal((await spaceRequest(saveSpace)).status,409)
    const stale = await spaceRequest(compare)
    assert.equal(stale.status, 409)
    assert.doesNotMatch(await stale.text(), /private|document|Edited|Work/)
    console.log('Account space API list, save, retry, open, compare, stale delete and removal passed against PostgreSQL')
    const account = async (command) => {
      const res = await fetch(base + '/api/pilot', {
        method: 'post',
        headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' },
        body: JSON.stringify(command),
      })
      const data = await res.json()
      assert.equal(res.status, 200, JSON.stringify(data))
      return data
    }
    const p = await ctx.newPage()
    p.setDefaultTimeout(5000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(origin + '/pilot.html')
    await p.fill('#origin', base)
    await p.click('#begin')
    await p.waitForFunction(() => {
      const status = document.getElementById('message').textContent
      return status && status !== 'Checking…'
    })
    console.log(await p.textContent('#message'))
    const code = await p.textContent('#code')
    assert.equal(code.length, 32)
    const paired = await account({ action: 'pair', label: 'Browser', code })
    await p.reload()
    await p.fill('#approval', paired.devices[0].approval)
    await p.click('#confirm')
    await p.waitForSelector('#check')
    const policy = pack.policies.find((q) => q.id === 'focus')
    const backup = {
      kind: 'aegis-policy',
      version: 1,
      rulePackVersion: pack.version,
      createdAt: new Date().toISOString(),
      settings: {
        activePolicyId: policy.id,
        strictMode: policy.strict,
        exportFormat: 'hosts',
        enabledCategories: Object.fromEntries(
          pack.services.map((s) => [s.category, policy.block.includes(s.category)]),
        ),
        allowDomains: ['api.aegis.test'],
        blockDomains: ['aegis.test'],
      },
    }
    await account({ action: 'publish', operationId: randomUUID(), base: 0, backup })
    await account({ action: 'assign', revision: 1, deviceIds: [paired.devices[0].id] })
    await p.click('#check')
    await p.waitForSelector('#apply:enabled')
    await p.click('#apply')
    await p.waitForFunction(() => {
      const status = document.getElementById('message').textContent
      return status && status !== 'Checking…'
    })
    console.log(await p.textContent('#message'))
    const status = await account({ action: 'status' })
    assert.equal(status.devices[0].result, 'applied')
    assert.equal(status.devices[0].digest.length, 64)
    await account({ action: 'revoke', deviceId: paired.devices[0].id })
    await p.click('#check')
    await p.waitForFunction(() => document.getElementById('message').textContent.startsWith('Pairing or'))
    assert.deepEqual(errors, [])
    console.log(
      'Profile paired, P-256 proof persisted, account assigned, Chromium read back, ACK stored, revocation enforced',
    )
  } finally {
    await ctx?.close()
    await app?.close()
    server.closeAllConnections()
    server.close()
  }
}
const pg = new EmbeddedPostgres({
  port: 57322,
  databaseDir: process.cwd() + '/output/pg-test/cluster-' + randomUUID(),
  user: 'postgres',
  password: 'test-' + randomUUID(),
  persistent: false,
  onLog: () => {},
  onError: (err) => console.error(String(err).slice(-500)),
})
await pg.initialise()
await pg.start()
const db = pg.getPgClient('postgres', '127.0.0.1')
await db.connect()
try {
  await db.query(
    'create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select null::uuid $$;',
  )
  if (process.argv.includes('--schema')) {
    console.log('Testing a fresh database from supabase/schema.sql')
    await db.query(readFileSync('supabase/schema.sql', 'utf8'))
  } else {
    for (const filename of readdirSync('supabase/migrations').sort()) {
      console.log(filename)
      await db.query(readFileSync('supabase/migrations/' + filename, 'utf8'))
    }
  }
  await db.query(readFileSync('supabase/tests/transactional_backend.sql', 'utf8'))
  await test(pg, db)
  console.log('Transactional backend and pilot checks passed.')
} finally {
  await db.end()
  await pg.stop()
}
