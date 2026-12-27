import { describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
// @ts-expect-error — extension modules deliberately run as plain JavaScript
import { createController, loadActivePack, REFRESH_ALARM, RESUME_ALARM, SCHEDULE_ALARM, SESSION_ALARM } from './controller.js'
// @ts-expect-error — extension modules deliberately run as plain JavaScript
import { normalizeState, MAX_EXCEPTIONS } from './state.js'
// @ts-expect-error — extension modules deliberately run as plain JavaScript
import { sanitizePack } from './pack-validate.js'
// @ts-expect-error — shared plain JavaScript clock logic
import { readSchedule, scheduleWindow } from './schedule.js'
// @ts-expect-error — extension modules deliberately run as plain JavaScript
import { prepareSpace, writeBrowserSpace } from './spaces.js'
import { readSpaceFile } from './space-file.js'
import pack from './rules/pack.json'

type Rule = { id: number; condition?: { urlFilter?: string; regexFilter?: string }; action?: { type: string } }

function browser(initial: Record<string, unknown> = {}) {
  const data = { ...initial }
  let rules: Rule[] = []
  let temporary: Rule[] = []
  const memory: Record<string, unknown> = {}
  const api = {
    storage: { session: {
      get: vi.fn(async (defaults: object) => ({ ...defaults, ...memory })),
      set: vi.fn(async (values: object) => { Object.assign(memory, values) }),
      remove: vi.fn(async (key: string) => { delete memory[key] }),
    }, local: {
      get: vi.fn(async (defaults: Record<string, unknown>) => Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, key in data ? data[key] : fallback]))),
      set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(data, values) }),
    } },
    declarativeNetRequest: {
      getSessionRules: vi.fn(async () => temporary),
      updateSessionRules: vi.fn(async ({ addRules, removeRuleIds }: { addRules: Rule[]; removeRuleIds: number[] }) => {
        temporary = [...temporary.filter(rule => !removeRuleIds.includes(rule.id)), ...addRules]
      }),
      getDynamicRules: vi.fn(async () => rules),
      updateDynamicRules: vi.fn(async ({ addRules }: { addRules: Rule[]; removeRuleIds: number[] }) => { rules = addRules }),
    },
    alarms: { create: vi.fn(async () => {}), clear: vi.fn(async () => true) },
    action: { setBadgeText: vi.fn(async () => {}), setBadgeBackgroundColor: vi.fn(async () => {}) },
  }
  return { api, data, rules: () => rules, passes: () => temporary, memory }
}

const bundled = async () => pack

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

describe('extension state', () => {
  it('recovers expired pauses after sleep while preserving intentional indefinite pauses', () => {
    expect(normalizeState({ paused: true, resumeAt: 999 }, 1000)).toMatchObject({ paused: false, resumeAt: null })
    expect(normalizeState({ paused: true, resumeAt: 1001 }, 1000)).toMatchObject({ paused: true, resumeAt: 1001 })
    expect(normalizeState({ paused: true }, 1000)).toMatchObject({ paused: true, resumeAt: null })
  })

  it('canonicalizes corrupt exception lists, bounds their size, and gives allow rules precedence', () => {
    const state = normalizeState({ allowDomains: ['HTTPS://WWW.Example.com/path', 'example.com', 42], blockDomains: ['example.com', '*', 'test.example.com'] })
    expect(state.allowDomains).toEqual(['example.com'])
    expect(state.blockDomains).toEqual(['test.example.com'])
    expect(normalizeState({ blockDomains: Array.from({ length: 1000 }, (_, i) => `site${i}.example.com`) }).blockDomains).toHaveLength(MAX_EXCEPTIONS)
  })
})

describe('extension lifecycle', () => {
  it('repairs unknown stored policy IDs so the popup can confirm the applied state', async () => {
    const { api, data } = browser({ activePolicyId: 'old-policy' })
    await createController(api, { loadBundled: bundled }).apply()
    expect(data.activePolicyId).toBe('strict-no-ai')
    expect(data.appliedState).toMatchObject({ activePolicyId: data.activePolicyId })
  })

  it('keeps successful enforcement status when the cosmetic toolbar badge fails', async () => {
    const { api, data, rules } = browser()
    api.action.setBadgeText.mockRejectedValueOnce(new Error('Toolbar unavailable'))
    expect(await createController(api, { loadBundled: bundled }).apply()).toMatchObject({ ok: true })
    expect(data.enforcementStatus).toBe('applied')
    expect(rules().length).toBeGreaterThan(0)
  })

  it('still applies protection if scheduling the remote update check fails', async () => {
    const { api, data } = browser()
    api.alarms.create.mockRejectedValueOnce(new Error('Alarm unavailable'))
    expect(await createController(api, { loadBundled: bundled }).start()).toMatchObject({ ok: true })
    expect(data.enforcementStatus).toBe('applied')
  })

  it('handles storage failure at the start of a remote refresh', async () => {
    const { api } = browser()
    api.storage.local.set.mockRejectedValueOnce(new Error('Storage unavailable'))
    expect(await createController(api, { loadBundled: bundled }).refresh()).toMatchObject({ ok: false })
  })
  it('records successful enforcement only after the browser confirms rules', async () => {
    const { api, data, rules } = browser()
    const controller = createController(api, { loadBundled: bundled, now: () => 1000 })
    await controller.start()
    expect(api.alarms.create).toHaveBeenCalledWith(REFRESH_ALARM, { periodInMinutes: 360, delayInMinutes: 1 })
    expect(data.enforcementStatus).toBe('applied')
    expect(data.appliedState).toMatchObject({ activePolicyId: 'strict-no-ai', paused: false, appliedAt: new Date(1000).toISOString() })
    expect(rules().some((rule) => rule.condition?.urlFilter === '||chatgpt.com^')).toBe(true)
  })

  it('auto-resumes a timed pause after a worker restart and keeps custom blocks during the pause', async () => {
    const { api, data, rules } = browser({ paused: true, resumeAt: 2000, blockDomains: ['custom.example.com'] })
    let now = 1000
    const controller = createController(api, { loadBundled: bundled, now: () => now })
    await controller.apply()
    expect(api.alarms.create).toHaveBeenCalledWith(RESUME_ALARM, { when: 2000 })
    expect(rules().map((rule) => rule.condition?.urlFilter)).toEqual(['||custom.example.com^'])
    now = 3000
    const restarted = createController(api, { loadBundled: bundled, now: () => now })
    await restarted.start()
    expect(data.paused).toBe(false)
    expect(data.resumeAt).toBe(null)
    expect(api.alarms.clear).toHaveBeenCalledWith(RESUME_ALARM)
    expect(rules().some((rule) => rule.condition?.urlFilter === '||chatgpt.com^')).toBe(true)
  })

  it('retains last successful rules and snapshot on failure, then recovers on retry', async () => {
    const { api, data, rules } = browser()
    const controller = createController(api, { loadBundled: bundled })
    await controller.apply()
    const previous = rules()
    const snapshot = data.appliedState
    data.paused = true
    api.declarativeNetRequest.updateDynamicRules.mockRejectedValueOnce(new Error('Browser rejected update'))
    expect(await controller.apply()).toMatchObject({ ok: false })
    expect(data.enforcementStatus).toBe('error')
    expect(data.appliedState).toEqual(snapshot)
    expect(rules()).toEqual(previous)
    expect(api.action.setBadgeText).toHaveBeenLastCalledWith({ text: '!' })
    await controller.apply()
    expect(data.enforcementStatus).toBe('applied')
    expect(rules()).toEqual([])
  })

  it('serializes rapid policy changes so the last selection always wins', async () => {
    const { api, data, rules } = browser()
    const controller = createController(api, { loadBundled: bundled })
    const entered = deferred<void>()
    const release = deferred<void>()
    const original = api.declarativeNetRequest.updateDynamicRules.getMockImplementation()!
    api.declarativeNetRequest.updateDynamicRules.mockImplementationOnce(async (options) => {
      entered.resolve()
      await release.promise
      return original(options)
    })
    const first = controller.apply()
    await entered.promise
    data.activePolicyId = 'focus'
    const second = controller.apply()
    expect(api.declarativeNetRequest.updateDynamicRules).toHaveBeenCalledTimes(1)
    release.resolve()
    await Promise.all([first, second])
    expect(data.appliedState).toMatchObject({ activePolicyId: 'focus' })
    expect(rules().some((rule) => rule.condition?.urlFilter === '||cursor.com^')).toBe(false)
    expect(rules().some((rule) => rule.condition?.urlFilter === '||chatgpt.com^')).toBe(true)
  })

  it('prefers a newer bundled pack over an older cached remote pack', async () => {
    const { api } = browser({ remotePack: { ...pack, version: '1900.01.01' } })
    expect((await loadActivePack(api, bundled)).version).toBe(pack.version)
  })

  it('a slow network refresh cannot hold up a pause', async () => {
    const { api, data } = browser({ paused: true })
    const remote = deferred<unknown>()
    const controller = createController(api, { loadBundled: bundled, fetchPack: () => remote.promise })
    const refresh = controller.refresh()
    await controller.apply()
    expect(data.appliedState).toMatchObject({ paused: true })
    remote.resolve({ pack: sanitizePack(pack), meta: { counter: 1, digest: 'd', expires: Date.now() + 10000 } })
    await refresh
    expect(data.refreshStatus).toBe('current')
  })

  it('keeps the active pack on network failure or a remote downgrade', async () => {
    const { api, data } = browser()
    const controller = createController(api, { loadBundled: bundled, fetchPack: async () => { throw new Error('Offline') } })
    expect(await controller.refresh()).toMatchObject({ ok: false })
    expect(data.refreshStatus).toBe('error')
    expect(data.remotePack).toBeUndefined()
    const older = createController(api, { loadBundled: bundled, fetchPack: async () => ({ ...pack, version: '1900.01.01' }) })
    await older.refresh()
    expect(data.remotePack).toBeUndefined()
  })
})

describe('verified browser changes', () => {
  it('preserves undo across repeated reads and restores an exact prior digest as a new revision', async () => {
    const { api, data, rules } = browser()
    const controller = createController(api, { loadBundled: bundled })
    const first = await controller.apply()
    const original = rules()
    data.activePolicyId = 'focus'
    const next = await controller.apply()
    expect(next.receipt.revision).toBe(2)
    await controller.apply()
    expect(api.declarativeNetRequest.updateDynamicRules).toHaveBeenCalledTimes(2)
    const undone = await controller.undo()
    expect(undone.receipt).toMatchObject({ revision: 3, kind: 'undo', digest: first.receipt.digest })
    expect(rules()).toEqual(original)
    expect(data.activePolicyId).toBe('strict-no-ai')
    expect(JSON.stringify(undone.receipt)).not.toContain('openai')
  })

  it('reinstalls the old rules when Chromium reports a partial replacement', async () => {
    const { api, data, rules } = browser()
    const controller = createController(api, { loadBundled: bundled })
    const { receipt } = await controller.apply()
    const original = rules()
    data.activePolicyId = 'focus'
    api.declarativeNetRequest.getDynamicRules.mockResolvedValueOnce(original).mockResolvedValueOnce([])
    const result = await controller.apply()
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('Previous rules confirmed') })
    expect(rules()).toEqual(original)
    expect(data.receipt).toEqual(receipt)
    expect(data.enforcementStatus).toBe('error')
  })

  it('reports uncertainty when both readback and rollback fail', async () => {
    const { api, data, rules } = browser()
    const controller = createController(api, { loadBundled: bundled })
    await controller.apply()
    data.activePolicyId = 'focus'
    const dnr = api.declarativeNetRequest
    dnr.getDynamicRules.mockResolvedValueOnce(rules()).mockRejectedValueOnce(new Error('readback'))
    dnr.updateDynamicRules.mockImplementationOnce(dnr.updateDynamicRules.getMockImplementation()!).mockRejectedValueOnce(new Error('restore'))
    expect((await controller.apply()).error).toContain('status unconfirmed')
    expect(data.enforcementStatus).toBe('error')
  })

  it('restores the verified artifact if the status write fails', async () => {
    const { api, data, rules } = browser()
    const controller = createController(api, { loadBundled: bundled })
    await controller.apply()
    const original = rules()
    data.activePolicyId = 'focus'
    const set = api.storage.local.set
    set.mockImplementationOnce(set.getMockImplementation()!).mockRejectedValueOnce(new Error('quota'))
    expect((await controller.apply()).ok).toBe(false)
    expect(rules()).toEqual(original)
    expect(data.enforcementStatus).toBe('error')
  })

  it('halts inherited conflicts until explicitly allowed and rejects pauses that remove required blocks', async () => {
    const { api, data, rules } = browser({ activePolicyId: 'focus', mustWork: ['api.openai.com'], mustBlock: ['chatgpt.com'] })
    const controller = createController(api, { loadBundled: bundled })
    expect((await controller.apply()).error).toContain('openai.com would block')
    expect(rules()).toEqual([])
    data.allowDomains = ['api.openai.com']
    expect((await controller.apply()).ok).toBe(true)
    const original = rules()
    data.paused = true
    expect((await controller.apply()).error).toContain('must stay blocked')
    expect(rules()).toEqual(original)
    expect((await controller.discard()).ok).toBe(true)
    expect(data.paused).toBe(false)
  })

  it('never auto-promotes a conflicting pack, even when the user has paused', async () => {
    const { api, data } = browser({ activePolicyId: 'focus', mustWork: ['required.example'], paused: true })
    const newer = sanitizePack({ ...pack, version: '2026.07.11' })
    newer.services[0].domains.push('required.example')
    const controller = createController(api, { loadBundled: bundled, fetchPack: async () => ({
      pack: newer, meta: { counter: 2, digest: 'new', expires: Date.now() + 60000 },
    }) })
    const first = await controller.apply()
    expect((await controller.refresh()).ok).toBe(false)
    expect(data.signedRelease).toBeUndefined()
    expect(data.receipt).toEqual(first.receipt)
    expect(data.refreshStatus).toBe('error')
  })

  it('preserves local checks on a custom policy import, validates category scope and rejects silent truncation', async () => {
    const { api, data } = browser({ mustWork: ['api.openai.com'], allowDomains: ['api.openai.com'] })
    const controller = createController(api, { loadBundled: bundled })
    await controller.apply()
    const settings = {
      activePolicyId: 'custom', strictMode: false, enabledCategories: { chat: true, coding: true, api: false, creative: true, search: false },
      allowDomains: [] as string[], blockDomains: [] as string[],
    }
    const raw = () => JSON.stringify({ kind: 'aegis-policy', version: 1, rulePackVersion: pack.version, settings })
    expect((await controller.importPolicy(raw())).ok).toBe(false)
    settings.allowDomains = ['api.openai.com']
    expect((await controller.importPolicy(raw())).ok).toBe(true)
    expect(data.appliedState).toMatchObject({ ...settings, mustWork: ['api.openai.com'] })
    settings.blockDomains = Array.from({ length: 501 }, (_, i) => i + '.example')
    expect((await controller.importPolicy(raw())).ok).toBe(false)
    expect(data.blockDomains).toEqual([])
  })
})

describe('weekly preset windows', () => {
  const monday = { days: [1], start: '09:00', end: '17:00', policyId: 'focus' }
  const at = (date: number, hour: number, minutes = 0) =>
    new Date(2026, 11, date, hour, minutes).getTime() // 14 December is Monday.
  const allOff = { chat: false, search: false, creative: false, api: false, coding: false }

  it.each([
    { days: [] }, { days: [0, 0] }, { days: [7] }, { days: [0.1] },
    { start: '9:00' }, { end: '24:00' }, { end: '09:00' },
    { end: '19:60' }, { policyId: 'unrecognized' },
  ])('rejects invalid windows before scheduling %o', update => {
    expect(() => readSchedule({ ...monday, ...update }, pack)).toThrow()
  })

  it('starts inclusively, ends exclusively and advances through the next week', () => {
    expect(scheduleWindow(monday, at(14, 8, 59) + 59_900)).toMatchObject({ active: false, next: at(14, 9) })
    expect(scheduleWindow(monday, at(14, 9))).toMatchObject({ active: true, next: at(14, 17) })
    expect(scheduleWindow(monday, at(14, 17))).toMatchObject({ active: false, next: at(21, 9) })
  })

  it('assigns the early hours of an overnight window to the previous weekday', () => {
    const overnight = { ...monday, days: [6], start: '22:15', end: '02:30' }
    expect(scheduleWindow(overnight, at(12, 1)).active).toBe(false)
    expect(scheduleWindow(overnight, at(12, 23))).toMatchObject({ active: true, next: at(13, 2, 30) })
    expect(scheduleWindow(overnight, at(13, 1))).toMatchObject({ active: true, next: at(13, 2, 30) })
    expect(scheduleWindow(overnight, at(13, 2, 30))).toMatchObject({ active: false, next: at(19, 22, 15) })
  })

  it('follows local wall time through skipped and repeated hours', () => {
    // Keep the test isolated from the runner's local timezone and other workers.
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { scheduleWindow } from './extension/schedule.js'
      const span = { days: [0], start: '02:15', end: '04:00' }
      const next = (start) => new Date(scheduleWindow(span, Date.parse(start)).next).toISOString()
      const spring = next('2026-10-03T15:59:30Z')
      span.end = '02:45'
      const repeat = next('2026-04-04T15:55:00Z')
      console.log(JSON.stringify([spring, repeat]))
    `], { env: { ...process.env, TZ: 'Australia/Melbourne' }, encoding: 'utf8' })
    expect(JSON.parse(output)).toEqual(['2026-10-03T16:00:00.000Z', '2026-04-04T16:15:00.000Z'])
  })

  it('restores a custom policy across sleep, including local exceptions and checks', async () => {
    const selected = {
      activePolicyId: 'custom', enabledCategories: { ...allOff, coding: true }, strictMode: true,
      mustBlock: ['always.example'], mustWork: ['api.openai.com'],
      blockDomains: ['always.example'], allowDomains: ['api.openai.com'],
    }
    const { api, data, rules } = browser(selected)
    let clock = at(14, 8, 51)
    const opts = { loadBundled: bundled, now: () => clock }
    const controller = createController(api, opts)
    const baseline = await controller.start()
    const original = rules()
    expect((await controller.setSchedule(monday)).ok).toBe(true)
    expect(api.alarms.create).toHaveBeenCalledWith(SCHEDULE_ALARM, {
      when: at(14, 9), periodInMinutes: 30,
    })
    expect(rules()).toEqual(original)
    clock = at(14, 13)
    const middle = await createController(api, opts).start()
    expect(middle.receipt.kind).toBe('schedule')
    expect(middle.receipt.digest).not.toBe(baseline.receipt.digest)
    expect(data.appliedState).toMatchObject({ activePolicyId: 'focus', normal: selected })
    expect(data.activePolicyId).toBe('custom')
    expect((await controller.reconcile()).receipt.revision).toBe(middle.receipt.revision)
    clock = at(15, 2)
    expect((await controller.reconcile()).receipt.digest).toBe(baseline.receipt.digest)
    expect(data.appliedState).toMatchObject(selected)
    expect(rules()).toEqual(original)
    clock = at(21, 10)
    await controller.reconcile()
    expect((await controller.setSchedule(null)).ok).toBe(true)
    expect(api.alarms.clear).toHaveBeenCalledWith(SCHEDULE_ALARM)
    expect(data.focusSchedule).toBeNull()
    expect(rules()).toEqual(original)
  })

  it('preflights the inactive preset and prevents covert replacements by imports or undo', async () => {
    const { api, data, rules } = browser({
      activePolicyId: 'custom', enabledCategories: allOff, mustWork: ['chatgpt.com'],
    })
    const controller = createController(api, { loadBundled: bundled, now: () => at(14, 8) })
    const original = await controller.start()
    expect((await controller.setSchedule(monday)).error).toContain('Scheduled policy')
    expect(data.focusSchedule).toBeUndefined()
    expect(data.receipt).toEqual(original.receipt)
    expect(rules()).toEqual([])
    data.allowDomains = ['chatgpt.com']
    await controller.apply()
    expect((await controller.setSchedule(monday)).ok).toBe(true)
    expect((await controller.importPolicy('{}')).error).toContain('weekly schedule')
    expect((await controller.undo()).error).toContain('weekly schedule')
    expect(data.focusSchedule).toEqual({ version: 2, windows: [monday] })
  })

  it('honours manual pauses and resumes into the current window, even after restart', async () => {
    const { api, data, rules } = browser({ blockDomains: ['custom.example'] })
    let clock = at(14, 8)
    const opts = { loadBundled: bundled, now: () => clock }
    const controller = createController(api, opts)
    await controller.start()
    await controller.setSchedule(monday)
    data.paused = true
    data.resumeAt = at(14, 10)
    await controller.apply()
    clock = at(14, 9)
    await controller.reconcile()
    expect(data.appliedState).toMatchObject({ paused: true })
    expect(rules().map(rule => rule.condition?.urlFilter)).toEqual(['||custom.example^'])
    clock = at(14, 11)
    await createController(api, opts).start()
    expect(data.appliedState).toMatchObject({ paused: false, activePolicyId: 'focus' })
    data.paused = true
    data.resumeAt = null
    await controller.apply()
    clock = at(14, 19)
    await controller.reconcile()
    expect(data.appliedState).toMatchObject({ paused: true, activePolicyId: 'strict-no-ai' })
  })

  it('keeps the old schedule and rules if rearming or replacing them fails', async () => {
    const { api, data, rules } = browser()
    const controller = createController(api, { loadBundled: bundled, now: () => at(14, 10) })
    const initial = await controller.start()
    const prior = rules()
    api.alarms.create.mockRejectedValueOnce(new Error('alarm failed'))
    expect((await controller.setSchedule(monday)).ok).toBe(false)
    expect(data.receipt).toEqual(initial.receipt)
    expect(data.focusSchedule).toBeUndefined()
    expect(rules()).toEqual(prior)
    expect((await controller.setSchedule(monday)).ok).toBe(true)
    const scheduled = rules()
    api.declarativeNetRequest.updateDynamicRules.mockRejectedValueOnce(new Error('update failed'))
    expect((await controller.setSchedule(null)).ok).toBe(false)
    expect(data.focusSchedule).toEqual({ version: 2, windows: [monday] })
    expect(rules()).toEqual(scheduled)
    expect((await controller.setSchedule(null)).ok).toBe(true)
    expect(rules()).toEqual(prior)
  })

  it('continues the last confirmed schedule without accepting a conflicting edit', async () => {
    const { api, data, rules } = browser({ activePolicyId: 'custom', enabledCategories: allOff })
    let clock = at(14, 10)
    const controller = createController(api, { loadBundled: bundled, now: () => clock })
    await controller.start()
    await controller.setSchedule(monday)
    data.mustBlock = ['chatgpt.com']
    expect((await controller.apply()).error).toContain('Normal policy')
    clock = at(14, 18)
    await controller.reconcile()
    expect(data.enforcementStatus).toBe('error')
    expect(data.mustBlock).toEqual(['chatgpt.com'])
    expect(data.appliedState).toMatchObject({ activePolicyId: 'custom', mustBlock: [] })
    expect(rules()).toEqual([])
    expect((await controller.discard()).ok).toBe(true)
    expect(data.mustBlock).toEqual([])
  })

  it('rejects a candidate pack that would break a check during future windows', async () => {
    const { api, data } = browser({
      activePolicyId: 'custom', enabledCategories: allOff, mustWork: ['work.example'],
    })
    const newer = sanitizePack({ ...pack, version: '2026.07.11' })
    newer.services[0].domains.push('work.example')
    const controller = createController(api, {
      loadBundled: bundled, now: () => at(14, 7),
      fetchPack: async () => ({
        pack: newer, meta: { counter: 2, digest: 'new', expires: at(14, 15) },
      }),
    })
    await controller.start()
    const current = await controller.setSchedule(monday)
    expect((await controller.refresh()).ok).toBe(false)
    expect(data.receipt).toEqual(current.receipt)
    expect(data.signedRelease).toBeUndefined()
  })
})

describe('timed focus sessions', () => {
  const start = { action: 'start', minutes: 25, policyId: 'strict-no-ai', domains: ['temporary.example'] }
  const endAt = (now: number) => now + start.minutes * 60_000
  const base = { activePolicyId: 'focus', blockDomains: ['always.example'], allowDomains: ['api.openai.com'] }
  const filters = (items: Rule[]) => items.filter(rule => rule.action?.type === 'block').map(rule => rule.condition?.urlFilter)

  it.each([
    { minutes: '25' }, { minutes: 24.5 }, { minutes: -1 }, { minutes: 600 }, { policyId: 'missing' },
    { domains: [null] }, { domains: ['user:secret@example.com'] }, { domains: ['private.example/token'] },
    { domains: Array.from({ length: 21 }, (_, index) => index + '.test') },
    { policyId: null, domains: [] }, { action: 'replace' }, { action: 'extend' },
  ])('refuses malformed session requests without touching the installed rules %o', async change => {
    const { api, data, rules } = browser(base)
    const controller = createController(api, { loadBundled: bundled })
    const prior = await controller.start()
    const original = rules()
    expect((await controller.setSession({ ...start, ...change })).ok).toBe(false)
    expect(data.focusSession).toBeUndefined()
    expect(data.receipt).toEqual(prior.receipt)
    expect(rules()).toEqual(original)
  })

  it('adds to the existing rules, preserves exceptions and does not disclose session sites in receipts', async () => {
    const { api, data, rules } = browser({ ...base, mustBlock: ['chatgpt.com'], mustWork: ['api.openai.com'] })
    const controller = createController(api, { loadBundled: bundled, now: () => 1000 })
    const initial = await controller.start()
    const original = rules()
    const session = await controller.setSession({ ...start, endsAt: 1001 })
    expect(session.receipt).toMatchObject({ revision: 2, kind: 'session' })
    expect(session.receipt.digest).not.toBe(initial.receipt.digest)
    expect(JSON.stringify(session.receipt)).not.toMatch(/temporary|example|strict-no-ai/)
    expect(data.focusSession).toMatchObject({ startedAt: 1000, endsAt: endAt(1000) })
    expect(api.alarms.create).toHaveBeenCalledWith(SESSION_ALARM, { when: endAt(1000), periodInMinutes: 1 })
    expect(filters(rules())).toEqual(expect.arrayContaining([...filters(original), '||temporary.example^', '||cursor.com^']))
    expect(filters(rules())).not.toContain('||api.openai.com^')
    expect(data.blockDomains).toEqual(base.blockDomains)
    expect(data.activePolicyId).toBe(base.activePolicyId)
    const unchanged = await controller.reconcile()
    expect(unchanged.receipt.revision).toBe(session.receipt.revision)
    const ended = await controller.setSession({ action: 'end', endsAt: endAt(1000) })
    expect(ended.receipt).toMatchObject({ revision: 3, kind: 'session', digest: initial.receipt.digest })
    expect(data.focusSession).toBeNull()
    expect(JSON.stringify(data)).not.toContain('temporary.example')
    expect(rules()).toEqual(original)
    expect(api.alarms.clear).toHaveBeenCalledWith(SESSION_ALARM)
  })

  it('preserves exact www scope without widening a strict rule to unrelated categories', async () => {
    const selected = {
      activePolicyId: 'custom', strictMode: true,
      enabledCategories: { chat: false, coding: true, search: false, creative: false, api: false },
    }
    const { api, rules } = browser(selected)
    const controller = createController(api, { loadBundled: bundled })
    await controller.start()
    const prior = filters(rules())
    await controller.setSession({ ...start, domains: ['www.temporary.example'], policyId: 'focus' })
    const updated = filters(rules())
    expect(updated).toEqual(expect.arrayContaining([...prior, '||chatgpt.com^', '||www.temporary.example^']))
    expect(updated).not.toContain('||temporary.example^')
    expect(updated).not.toContain('||aiplatform.googleapis.com^')
  })

  it('persists an extension of the deadline across restart and rejects stale or excessive requests', async () => {
    const { api, data, rules } = browser(base)
    let now = 5000
    const options = { loadBundled: bundled, now: () => now }
    const controller = createController(api, options)
    const initial = await controller.start()
    const session = await controller.setSession(start)
    const first = endAt(now)
    const extend = { action: 'extend', endsAt: first }
    const [updated, duplicate] = await Promise.all([controller.setSession(extend), controller.setSession(extend)])
    expect(updated.receipt).toMatchObject({ revision: 3, kind: 'session', digest: session.receipt.digest })
    expect(duplicate.ok).toBe(false)
    expect((await controller.setSession({ action: 'end', endsAt: first })).ok).toBe(false)
    now = first
    expect((await createController(api, options).start()).receipt.revision).toBe(3)
    expect(filters(rules())).toContain('||temporary.example^')
    const increment = 15 * 60_000
    for (let i = 1; i < 14; i++) {
      expect((await controller.setSession({ action: 'extend', endsAt: first + i * increment })).ok).toBe(true)
    }
    const final = first + 14 * increment
    expect((await controller.setSession({ action: 'extend', endsAt: final })).ok).toBe(false)
    now = final - 1
    expect((await controller.reconcile()).receipt.digest).toBe(session.receipt.digest)
    now = final
    expect((await createController(api, options).start()).receipt.digest).toBe(initial.receipt.digest)
    expect(data.focusSession).toBeNull()
  })

  it('keeps session rules over a weekly boundary then returns to the current scheduled policy', async () => {
    const { api, data, rules } = browser(base)
    const date = (hour: number, minute: number) => new Date(2026, 11, 14, hour, minute).getTime()
    let now = date(8, 50)
    const controller = createController(api, { now: () => now, loadBundled: bundled })
    await controller.start()
    await controller.setSchedule({ days: [1], start: '09:00', end: '17:00', policyId: 'strict-no-ai' })
    await controller.setSession({ ...start, policyId: null })
    expect(filters(rules())).toContain('||temporary.example^')
    expect(filters(rules())).not.toContain('||cursor.com^')
    now = date(9, 1)
    await controller.reconcile()
    expect(filters(rules())).toEqual(expect.arrayContaining(['||temporary.example^', '||cursor.com^']))
    now = date(9, 16)
    await controller.reconcile()
    expect(filters(rules())).not.toContain('||temporary.example^')
    expect(filters(rules())).toContain('||cursor.com^')
    expect(data.focusSchedule).toBeTruthy()
    expect(data.focusSession).toBeNull()
    expect(data.activePolicyId).toBe('focus')
  })

  it('keeps checks and allow exceptions effective, including after expiration', async () => {
    const { api, data, rules } = browser({ ...base, mustWork: ['cursor.com'] })
    let now = 1000
    const controller = createController(api, { loadBundled: bundled, now: () => now })
    await controller.start()
    const original = rules()
    expect((await controller.setSession(start)).error).toContain('must keep working')
    expect((await controller.setSession({ ...start, domains: ['sub.api.openai.com'] })).error).toContain('allow exception')
    expect(rules()).toEqual(original)
    expect((await controller.setSession({ ...start, policyId: null })).ok).toBe(true)
    data.mustBlock = ['temporary.example']
    expect((await controller.apply()).error).toContain('must stay blocked')
    now = endAt(now)
    await controller.reconcile()
    expect(data.focusSession).toBeNull()
    expect(rules()).toEqual(original)
    expect(data.mustBlock).toEqual(['temporary.example'])
    expect(data.enforcementStatus).toBe('error')
    await controller.discard()
    expect(data.mustBlock).toEqual([])
  })

  it('prevents a concurrent pause, schedule change, import or undo from bypassing the session', async () => {
    const { api, data, rules } = browser({ ...base, paused: true })
    const controller = createController(api, { loadBundled: bundled, now: () => 1000 })
    await controller.start()
    expect((await controller.setSession(start)).error).toContain('Resume')
    data.paused = false
    await controller.apply()
    await controller.setSession(start)
    const during = rules()
    expect((await controller.setSession(start)).ok).toBe(false)
    expect((await controller.undo()).ok).toBe(false)
    expect((await controller.importPolicy('{}')).ok).toBe(false)
    expect((await controller.setSchedule(null)).ok).toBe(false)
    data.paused = true
    expect((await controller.apply()).ok).toBe(false)
    expect(rules()).toEqual(during)
    expect((await controller.setSession({ action: 'end', endsAt: endAt(1000) })).ok).toBe(true)
    expect(data.enforcementStatus).toBe('error')
    expect(data.paused).toBe(true)
    expect(filters(rules())).not.toContain('||temporary.example^')
    expect(filters(rules())).toContain('||chatgpt.com^')
  })

  it('rolls back a rejected start or expiry and schedules a retry for the last confirmed session', async () => {
    const { api, data, rules } = browser(base)
    let now = 1000
    const controller = createController(api, { loadBundled: bundled, now: () => now })
    const initial = await controller.start()
    const before = rules()
    api.alarms.create.mockRejectedValueOnce(new Error('no alarm'))
    expect((await controller.setSession(start)).ok).toBe(false)
    expect(data.receipt).toEqual(initial.receipt)
    expect(rules()).toEqual(before)
    await controller.apply()
    const session = await controller.setSession(start)
    const during = rules()
    now = endAt(now)
    api.declarativeNetRequest.getDynamicRules.mockResolvedValueOnce(during).mockResolvedValueOnce([])
    expect((await controller.reconcile()).ok).toBe(false)
    expect(rules()).toEqual(during)
    expect(data.receipt).toEqual(session.receipt)
    expect(api.alarms.create).toHaveBeenLastCalledWith(SESSION_ALARM, { when: now + 60000, periodInMinutes: 1 })
    now += 60_000
    expect((await controller.reconcile()).ok).toBe(true)
    expect(data.focusSession).toBeNull()
    expect(rules()).toEqual(before)
  })

  it('offers an explicit recovery for unusable session data', async () => {
    const { api, data } = browser({ ...base, focusSession: { startedAt: 100, endsAt: 30 } })
    const controller = createController(api, { loadBundled: bundled, now: () => 200 })
    expect((await controller.start()).ok).toBe(false)
    expect((await controller.setSession({ action: 'end', endsAt: 30 })).ok).toBe(true)
    expect(data.focusSession).toBeNull()
    expect(data.enforcementStatus).toEqual('applied')
  })
})

describe('one-site access passes', () => {
  const start = { action: 'start', host: 'www.access.test', minutes: 15, revision: 1 }
  const initial = { blockDomains: ['access.test'] }
  const duration = 15 * 60_000
  const alarm = 'aegis-access-pass'

  async function setup(overrides: Record<string, unknown> = {}, at = 1000) {
    const env = browser({ ...initial, ...overrides })
    const paired = vi.fn(async () => false)
    let current = at
    const options = { now: () => current, loadBundled: bundled, paired }
    const create = () => createController(env.api, options)
    const controller = create()
    const result = await controller.start()
    expect(result.ok).toBe(true)
    return { ...env, controller, create, paired, before: result.receipt, setTime: (n: number) => { current = n } }
  }

  it.each([5, 15, 30])('allows only the exact HTTP(S) hostname for %i minutes, ignoring popup deadlines', async minutes => {
    const { controller, data, api, memory, rules, passes, before } = await setup()
    const baseline = structuredClone(rules())
    const result = await controller.setPass({ ...start, minutes, endsAt: 1e14 })
    const endsAt = 1000 + minutes * 60_000
    expect(result.ok).toBe(true)
    expect(memory.accessPass).toEqual({ host: start.host, startedAt: 1000, endsAt, revision: 2, minutes })
    expect(api.alarms.create).toHaveBeenCalledWith(alarm, { when: endsAt, periodInMinutes: 1 })
    expect(result.receipt).toMatchObject({ kind: 'pass', revision: 2 })
    expect(result.receipt.digest).not.toBe(before.digest)
    expect(JSON.stringify(data)).not.toContain(start.host)
    expect(rules()).toEqual(baseline)
    expect(passes()).toHaveLength(1)
    const rule = passes()[0]!
    expect(rule.action).toEqual({ type: 'allow' })
    const matches = new RegExp(rule.condition!.regexFilter!)
    for (const url of ['http://www.access.test/', 'https://www.access.test:83/x?q=a']) expect(url).toMatch(matches)
    for (const url of ['http://access.test/', 'http://z.www.access.test/', 'http://www.access.test.foo/',
      'http://www.access.test@other.site/', 'http://wwwXaccess.test/', 'ftp://www.access.test/', 'https://fake.test/www.access.test/'])
      expect(url).not.toMatch(matches)
    const ended = await controller.setPass({ action: 'end', revision: 2 })
    expect(ended.receipt).toMatchObject({ kind: 'pass', revision: 3, digest: before.digest })
    expect(data.passEndsAt).toBe(null)
    expect(memory.accessPass).toBeUndefined()
    expect(api.alarms.clear).toHaveBeenCalledWith(alarm)
    expect(passes()).toEqual([])
    expect(data.previousState).toBeNull()
  })

  it.each([
    { host: 'https://www.access.test/private' }, { host: '*.access.test' }, { host: 'notblocked.test' },
    { host: null }, { minutes: 0 }, { minutes: 60 }, { revision: 99 }, { action: 'extend' },
  ])('rejects stale or invalid approval %j', async overrides => {
    const { controller, data, passes, before } = await setup()
    expect((await controller.setPass({ ...start, ...overrides })).ok).toBe(false)
    expect(data.receipt).toEqual(before)
    expect(passes()).toEqual([])
  })

  it('rejects must-block names and descendants, paused settings, active focus and paired profiles', async () => {
    for (const overrides of [
      { mustBlock: [start.host] }, { mustBlock: ['access.test'] }, { paused: true },
      { focusSession: { policyId: null, domains: ['extra.test'], startedAt: 1000, endsAt: 100000 } },
    ]) {
      const { controller, passes } = await setup(overrides)
      expect((await controller.setPass(start)).ok).toBe(false)
      expect(passes()).toEqual([])
    }
    const { controller, paired, passes } = await setup()
    paired.mockResolvedValue(true)
    expect((await controller.setPass(start)).error).toContain('pilot')
    expect(passes()).toEqual([])
  })

  it('retains a verified session after worker suspension without reissuing, ends on the deadline and rejects old popups', async () => {
    const { controller, create, api, passes, before, setTime } = await setup()
    const [opened, duplicate] = await Promise.all([controller.setPass(start), controller.setPass(start)])
    expect(opened.ok).toBe(true)
    expect(duplicate.ok).toBe(false)
    expect((await controller.setPass({ action: 'end', revision: 1 })).ok).toBe(false)
    expect((await controller.setSession({ action: 'start', policyId: null, domains: ['extra.test'], minutes: 25 })).ok).toBe(false)
    expect((await controller.setSchedule(null)).ok).toBe(false)
    expect((await controller.importPolicy('{}')).error).toContain('access pass')
    expect((await controller.undo()).error).toContain('access pass')
    setTime(1000 + duration - 1)
    const checked = await create().reconcile()
    expect(checked.receipt.digest).toBe(opened.receipt.digest)
    expect(checked.receipt.revision).toBe(opened.receipt.revision)
    expect(passes()).toHaveLength(1)
    expect(api.declarativeNetRequest.updateSessionRules).toHaveBeenCalledTimes(1)
    setTime(1000 + duration)
    expect((await create().reconcile()).receipt.digest).toBe(before.digest)
    expect(passes()).toEqual([])
    expect((await create().reconcile()).receipt.revision).toBe(3)
  })

  it('never reinstalls a missing, expired, time-shifted, tampered or unclaimed session rule', async () => {
    for (const reason of ['clock', 'expired', 'missing', 'altered', 'orphan', 'exit', 'tampered', 'pilot', 'check', 'focus']) {
      const { controller, data, paired, memory, create, passes, before, setTime } = await setup()
      await controller.setPass(start)
      if (reason === 'clock') setTime(999)
      if (reason === 'expired') setTime(1000 + duration + 5000)
      if (reason === 'missing' || reason === 'exit') passes().length = 0
      if (reason === 'altered') passes()[0]!.condition!.regexFilter = '.*'
      if (reason === 'orphan' || reason === 'exit') delete memory.accessPass
      if (reason === 'tampered') memory.accessPass = { ...start, startedAt: 2000, endsAt: duration + 2000 }
      if (reason === 'pilot') paired.mockResolvedValue(true)
      if (reason === 'check') data.mustBlock = [start.host]
      if (reason === 'focus') data.focusSession = { domains: ['extra.test'], policyId: null, startedAt: 1000, endsAt: 3000 }
      const restored = await create().start()
      expect(passes(), reason).toEqual([])
      expect(memory.accessPass, reason).toBeUndefined()
      expect(restored.ok, reason).toBe(true)
      if (reason !== 'focus') expect(restored.receipt.digest, reason).toBe(before.digest)
    }
  })

  it('refuses a deadline across the next schedule change and returns to the correct preset on wake', async () => {
    const monday = new Date(2026, 11, 14, 8, 49).getTime()
    const focusSchedule = { days: [1], start: '09:00', end: '17:00', policyId: 'focus' }
    const { controller, data, passes, setTime } = await setup({ focusSchedule }, monday)
    expect((await controller.setPass(start)).error).toContain('schedule change')
    expect((await controller.setPass({ ...start, minutes: 5 })).ok).toBe(true)
    setTime(monday + duration)
    expect((await controller.reconcile()).ok).toBe(true)
    expect(passes()).toEqual([])
    expect(data.appliedState).toMatchObject({ activePolicyId: 'focus' })
  })

  it('retains undo of the last permanent policy change across a temporary pass', async () => {
    const { controller, data, before } = await setup()
    data.activePolicyId = 'focus'
    const updated = await controller.apply()
    const pass = await controller.setPass({ ...start, revision: updated.receipt.revision })
    await controller.setPass({ action: 'end', revision: pass.receipt.revision })
    expect((await controller.undo(updated.receipt.revision)).error).toContain('Browser rules changed')
    expect((await controller.importPolicy('{}', updated.receipt.revision)).error).toContain('Browser rules changed')
    expect((await controller.undo()).receipt.digest).toBe(before.digest)
  })

  it('cancels grants on alarm, session write, update, readback, durable save or concurrent edit failures', async () => {
    for (const reason of ['alarm', 'temporary', 'update', 'readback', 'save', 'edit', 'pilot']) {
      const { controller, api, memory, paired, passes, data, before } = await setup()
      const dnr = api.declarativeNetRequest
      const error = new Error('Failure')
      if (reason === 'alarm') api.alarms.create.mockRejectedValueOnce(error)
      if (reason === 'temporary') api.storage.session.set.mockRejectedValueOnce(error)
      if (reason === 'update') dnr.updateSessionRules.mockRejectedValueOnce(error)
      if (reason === 'readback') dnr.getSessionRules.mockResolvedValueOnce([]).mockResolvedValueOnce([])
      if (reason === 'save') api.storage.local.set.mockRejectedValueOnce(error)
      if (reason === 'pilot') paired.mockResolvedValueOnce(false).mockResolvedValue(true)
      if (reason === 'edit') {
        const update = dnr.updateSessionRules.getMockImplementation()!
        dnr.updateSessionRules.mockImplementationOnce(async options => {
          await update(options)
          data.mustBlock = [start.host]
        })
      }
      expect((await controller.setPass(start)).ok, reason).toBe(false)
      expect(passes(), reason).toEqual([])
      expect(data.receipt, reason).toEqual(before)
      expect(data.enforcementStatus, reason).toBe('error')
      expect(memory.accessPass, reason).toBeUndefined()
      expect((await controller.apply()).ok, reason).toBe(true)
    }
  })

  it('warns and retries when the browser refuses to remove a pass at expiry', async () => {
    const { controller, api, data, passes, setTime, before } = await setup()
    await controller.setPass(start)
    setTime(1000 + duration)
    api.declarativeNetRequest.updateSessionRules.mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error())
    expect((await controller.reconcile()).error).toContain('removal unconfirmed')
    expect(data.enforcementStatus).toBe('error')
    expect(api.alarms.create).toHaveBeenLastCalledWith(alarm, { when: 1000 + duration + 60000, periodInMinutes: 1 })
    expect((await controller.reconcile()).receipt.digest).toBe(before.digest)
    expect(passes()).toEqual([])
  })
})

describe('multi-window weekly planner', () => {
  const at = (day: number, hour: number, minute = 0) =>
    new Date(2026, 11, day, hour, minute).getTime() // 14 December is Monday.
  const morning = { days: [1], start: '09:00', end: '12:00', policyId: 'focus' }
  const afternoon = { days: [1], start: '12:00', end: '17:30', policyId: 'strict-no-ai' }
  const weekend = { days: [6], start: '23:00', end: '02:00', policyId: 'creative-allowed' }
  const week = { version: 2, windows: [morning, afternoon, weekend] }
  const filters = (rules: Rule[]) => rules.map(rule => rule.condition?.urlFilter)

  it('migrates 2.7 in place after readback and never converts a scheduled preset into the baseline', async () => {
    const { api, data, rules } = browser({ activePolicyId: 'workplace', focusSchedule: morning })
    let time = at(14, 10)
    const options = { now: () => time, loadBundled: bundled }
    api.declarativeNetRequest.updateDynamicRules.mockRejectedValueOnce(new Error('Unavailable'))
    expect((await createController(api, options).start()).ok).toBe(false)
    expect(data.focusSchedule).toEqual(morning)
    const first = await createController(api, options).start()
    expect(first.ok).toBe(true)
    expect(data.focusSchedule).toEqual({ version: 2, windows: [morning] })
    expect(data.appliedState).toMatchObject({ activePolicyId: 'focus', normal: { activePolicyId: 'workplace' } })
    const second = await createController(api, options).start()
    expect(second.receipt.revision).toBe(first.receipt.revision)
    expect(filters(rules())).not.toContain('||cursor.com^')
    time = at(14, 16)
    await createController(api, options).start()
    expect(data.appliedState).toMatchObject({ activePolicyId: 'workplace' })
  })

  it.each([
    { windows: [] }, { ...week, version: 0 }, { version: 2, windows: [] },
    { ...week, windows: [morning, null] }, { ...week, windows: [morning, { ...afternoon, days: [] }] },
    { ...week, windows: [morning, { ...afternoon, policyId: 'missing' }] },
    { ...week, windows: Array(9).fill(afternoon) },
    { ...week, windows: [morning, { ...afternoon, start: '11:59' }] },
    { ...week, windows: [weekend, { ...morning, days: [0], start: '01:59' }] },
    { ...week, windows: [weekend, { ...morning, days: [6], start: '22:00', end: '00:00' }] },
  ])('rejects the entire plan before touching rules, including cross-week overlaps %#', async invalid => {
    const { api, data } = browser()
    const controller = createController(api, { loadBundled: bundled, now: () => at(14, 8) })
    await controller.start()
    const original = await controller.setSchedule(week)
    api.alarms.create.mockClear()
    api.declarativeNetRequest.updateDynamicRules.mockClear()
    const result = await controller.setSchedule(invalid)
    expect(result.ok).toBe(false)
    expect(api.alarms.create).not.toHaveBeenCalled()
    expect(api.declarativeNetRequest.updateDynamicRules).not.toHaveBeenCalled()
    expect(data.focusSchedule).toEqual(week)
    expect(data.receipt).toEqual(original.receipt)
  })

  it('does not invent an extra midnight boundary and supports a week with no uncovered minute', () => {
    const fullDays = [0, 1, 2, 3, 4, 5, 6]
    const fullWeek = readSchedule({
      version: 2, windows: [
        { ...morning, days: fullDays, start: '00:00' },
        { ...afternoon, days: fullDays, end: '00:00' },
      ],
    }, pack)
    expect(scheduleWindow(fullWeek, at(12, 23, 59))).toMatchObject({
      active: true, next: at(13, 0), upcoming: { policyId: morning.policyId },
    })
    expect(scheduleWindow(fullWeek, at(13, 0))).toMatchObject({
      active: true, next: at(13, 12), upcoming: { policyId: afternoon.policyId },
    })
    expect(scheduleWindow(week, at(12, 23, 59))).toMatchObject({
      active: true, next: at(13, 2), current: weekend, upcoming: null,
    })
  })

  it('crosses touching windows, retries failed switches promptly and reconciles after sleep', async () => {
    const { api, data, rules } = browser({ activePolicyId: 'workplace' })
    let time = at(14, 11, 55)
    const opts = { loadBundled: bundled, now: () => time }
    const controller = createController(api, opts)
    await controller.start()
    const initial = await controller.setSchedule(week)
    expect(data.appliedState).toMatchObject({ activePolicyId: 'focus', nextChange: at(14, 12) })
    expect(filters(rules())).not.toContain('||cursor.com^')
    time = at(14, 12)
    api.declarativeNetRequest.updateDynamicRules.mockRejectedValueOnce(new Error('Write failed'))
    expect((await controller.reconcile()).ok).toBe(false)
    expect(data.receipt).toEqual(initial.receipt)
    expect(api.alarms.create).toHaveBeenLastCalledWith(SCHEDULE_ALARM, {
      when: time + 60_000, periodInMinutes: 30,
    })
    time += 60_000
    const checked = await controller.reconcile()
    expect(checked.receipt.kind).toBe('schedule')
    expect(filters(rules())).toContain('||cursor.com^')
    expect(data.appliedState).toMatchObject({ activePolicyId: 'strict-no-ai', nextChange: at(14, 17, 30) })
    time = at(20, 1)
    await createController(api, opts).start()
    expect(data.appliedState).toMatchObject({ activePolicyId: 'creative-allowed', nextChange: at(20, 2) })
    expect(filters(rules())).not.toContain('||midjourney.com^')
    time = at(20, 2)
    await controller.reconcile()
    expect(data.appliedState).toMatchObject({ activePolicyId: 'workplace', nextChange: at(21, 9) })
  })

  it('rejects conflicts in a later window, then validates a normal edit against all hours', async () => {
    const { api, data } = browser({ activePolicyId: 'focus', mustWork: ['cursor.com'] })
    const controller = createController(api, { loadBundled: bundled, now: () => at(14, 9) })
    await controller.start()
    expect((await controller.setSchedule(week)).error).toMatch(/Window 2.*cursor\.com/)
    data.allowDomains = ['cursor.com']
    await controller.apply()
    const saved = await controller.setSchedule(week)
    expect(saved.ok).toBe(true)
    data.mustBlock = ['midjourney.com']
    expect((await controller.apply()).error).toMatch(/Window 3.*midjourney\.com/)
    expect(data.receipt).toEqual(saved.receipt)
  })

  it('detects stale popup saves when only future hours changed and retains a disabled template', async () => {
    const { api, data } = browser({ activePolicyId: 'focus' })
    const opts = { loadBundled: bundled, now: () => at(14, 9) }
    const controller = createController(api, opts)
    await controller.start()
    const first = await controller.setSchedule(week)
    const later = { ...week, windows: [morning, afternoon, { ...weekend, end: '01:00' }] }
    const second = await controller.setSchedule(later, first.receipt.revision)
    expect(second.receipt.digest).toBe(first.receipt.digest)
    expect(second.receipt.revision).toBe(first.receipt.revision + 1)
    expect((await controller.setSchedule(week, first.receipt.revision)).error).toContain('changed')
    expect((await controller.setSchedule(null, first.receipt.revision)).error).toContain('changed')
    expect(data.focusSchedule).toEqual(later)
    expect((await controller.setSchedule(null, second.receipt.revision)).ok).toBe(true)
    expect(data.weeklyTemplate).toEqual(later)
    await createController(api, { ...opts, now: () => at(14, 15) }).start()
    expect(data.focusSchedule).toBeNull()
    expect(data.appliedState).toMatchObject({ activePolicyId: 'focus' })
    expect(api.alarms.clear).toHaveBeenCalledWith(SCHEDULE_ALARM)
  })

  it('keeps temporary sessions across adjacent presets and limits passes to one window', async () => {
    const { api, data, rules } = browser({ activePolicyId: 'workplace' })
    let time = at(14, 11, 56)
    const controller = createController(api, { loadBundled: bundled, now: () => time, paired: async () => false })
    await controller.start()
    const first = await controller.setSchedule(week)
    const pass = { action: 'start', host: 'chatgpt.com', minutes: 5, revision: first.receipt.revision }
    expect((await controller.setPass(pass)).error).toContain('schedule change')
    const running = await controller.setSession({ action: 'start', minutes: 25, domains: ['temp.example'], policyId: null })
    expect(running.ok).toBe(true)
    time = at(14, 12, 1)
    await controller.reconcile()
    expect(filters(rules())).toEqual(expect.arrayContaining(['||cursor.com^', '||temp.example^']))
    time = at(14, 12, 22)
    const done = await controller.reconcile()
    expect(filters(rules())).not.toContain('||temp.example^')
    expect(data.appliedState).toMatchObject({ activePolicyId: 'strict-no-ai' })
    expect((await controller.setPass({ ...pass, host: 'cursor.com', revision: done.receipt.revision })).ok).toBe(true)
    expect((await controller.setSchedule(null)).error).toContain('access pass')
    time = at(14, 18)
    await controller.reconcile()
    expect(data.appliedState).toMatchObject({ activePolicyId: 'workplace' })
  })

  it('allows recovery from an unrecognized schedule even without a prior receipt', async () => {
    const { api, data } = browser({ focusSchedule: { version: 42, windows: [morning] } })
    const controller = createController(api, { loadBundled: bundled, now: () => at(14, 9) })
    expect((await controller.start()).ok).toBe(false)
    expect((await controller.setSchedule(null, null)).ok).toBe(true)
    expect(data.focusSchedule).toBeNull()
    expect(data.weeklyTemplate).toBeNull()
  })
})

describe('private focus routines', () => {
  const entry = { name: 'Reading', minutes: 50, policyId: 'focus', domains: ['www.notes.example'] }
  const add = { action: 'save', revision: 0, previous: null, entry }

  it('stores only a normalized template, independent of enforcement, alarms and receipts', async () => {
    const { api, data, rules } = browser({ activePolicyId: 'focus' })
    const controller = createController(api, { loadBundled: bundled })
    await controller.start()
    const before = structuredClone({ data, rules: rules() })
    const stored = await controller.setRoutine({
      ...add, entry: { ...entry, name: '   Reading   ', domains: [...entry.domains, ...entry.domains],
        endsAt: 42, raw: 'https://www.notes.example/private', query: 'hidden' },
    })
    const expected = { version: 1, revision: 1, items: [entry] }
    expect(stored).toEqual({ ok: true, library: expected })
    expect(data).toEqual({ ...before.data, focusRoutines: expected })
    expect(rules()).toEqual(before.rules)
    expect(api.alarms.create).not.toHaveBeenCalledWith(SESSION_ALARM, expect.anything())
    const fresh = createController(api, { loadBundled: bundled })
    expect((await fresh.reconcile()).ok).toBe(true)
    expect(data.focusSession).toBeUndefined()
    expect((await fresh.setRoutine({ ...add, revision: 1, previous: 'Reading',
      entry: { ...entry, name: 'Study  hours', minutes: 90, policyId: null } })).library.items)
      .toEqual([{ ...entry, name: 'Study hours', minutes: 90, policyId: null }])
    expect((await fresh.setRoutine({ action: 'delete', previous: 'Study hours', revision: 2 })).ok).toBe(true)
    expect(data.focusRoutines).toEqual({ version: 1, revision: 3, items: [] })
    expect(JSON.stringify(data)).not.toMatch(/notes\.example|Reading|Study hours/)
  })

  it.each([
    { name: '' }, { name: '\u202euntrusted' }, { name: 'a'.repeat(37) }, { name: 'https://example.org/private' },
    { name: 'name@example.org' }, { minutes: 180 }, { minutes: '25' }, { policyId: 'unsupported' },
    { domains: ['www.example.org/secret'] }, { domains: ['user:pass@example.org'] },
    { domains: ['user@example.org'] }, { domains: ['LOCALHOST'] }, { domains: [null] },
    { domains: Array(21).fill('a.example') }, { domains: [], policyId: null },
  ])('refuses invalid routine data %o', async overrides => {
    const { api, data } = browser()
    const controller = createController(api, { loadBundled: bundled })
    expect((await controller.setRoutine({ ...add, entry: { ...entry, ...overrides } })).ok).toBe(false)
    expect(data).toEqual({})
  })

  it('serializes competing edits, rejects stale saves and detects case-insensitive aliases', async () => {
    const { api, data } = browser()
    const controller = createController(api, { loadBundled: bundled })
    const [first, other] = await Promise.all([
      controller.setRoutine(add),
      controller.setRoutine({ ...add, entry: { ...entry, name: 'Work' } }),
    ])
    expect(first.ok).toBe(true)
    expect(other.error).toContain('changed')
    expect((await controller.setRoutine({ ...add, entry: { ...entry, name: 'ＲEADING ' }, revision: 1 })).error)
      .toContain('taken')
    expect((await controller.setRoutine({ ...add, revision: 1, previous: 'Unknown' })).error).toContain('changed')
    expect((await controller.setRoutine({ action: 'delete', previous: entry.name, revision: 0 })).error).toContain('changed')
    expect(data.focusRoutines).toEqual(first.library)
  })

  it('limits the library to eight entries while still allowing changes and removals', async () => {
    const { api, data } = browser()
    const controller = createController(api, { loadBundled: bundled })
    for (let i = 0; i < 8; i++) {
      const next = await controller.setRoutine({ ...add, revision: i, entry: { ...entry, name: 'R' + i } })
      expect(next.ok).toBe(true)
    }
    expect((await controller.setRoutine({ ...add, revision: 8 })).error).toContain('Remove')
    expect((await controller.setRoutine({ ...add, previous: 'R2', revision: 8 })).ok).toBe(true)
    expect(data.focusRoutines).toMatchObject({ revision: 9 })
    expect((await controller.setRoutine({ action: 'delete', previous: 'R1', revision: 9 })).ok).toBe(true)
    expect((await controller.setRoutine({ ...add, previous: null, revision: 10, entry: { ...entry, name: 'Free' } })).ok).toBe(true)
  })

  it('isolates damaged storage from protection and requires explicit recovery', async () => {
    const broken = { version: 1, revision: 2, items: [entry, entry] }
    const { api, data } = browser({ focusRoutines: broken })
    const controller = createController(api, { loadBundled: bundled })
    expect((await controller.start()).ok).toBe(true)
    expect((await controller.setRoutine(add)).error).toContain('could not be read')
    expect(data.focusRoutines).toEqual(broken)
    expect((await controller.setRoutine({ action: 'reset' })).ok).toBe(true)
    expect((await controller.setRoutine(add)).ok).toBe(true)
    expect((await controller.setRoutine({ action: 'reset' })).ok).toBe(false)
    expect(data.focusRoutines).toEqual({ version: 1, revision: 1, items: [entry] })
  })

  it('allows deleting an obsolete preset without silently substituting a new one', async () => {
    const old = { version: 1, revision: 2, items: [{ ...entry, policyId: 'obsolete' }] }
    const { api, data } = browser({ focusRoutines: old })
    const controller = createController(api, { loadBundled: bundled })
    expect((await controller.setRoutine({ action: 'delete', previous: entry.name, revision: 2 })).ok).toBe(true)
    expect(data.focusRoutines).toEqual({ version: 1, revision: 3, items: [] })
  })

  it('recovers on storage failure and refuses session starts with a stale rule review', async () => {
    const { api, data } = browser()
    const controller = createController(api, { loadBundled: bundled })
    const start = await controller.start()
    api.storage.local.set.mockRejectedValueOnce(new Error('No space'))
    expect((await controller.setRoutine(add)).ok).toBe(false)
    expect(data.focusRoutines).toBeUndefined()
    expect((await controller.setRoutine(add)).ok).toBe(true)
    expect((await controller.setSession({ ...entry, action: 'start' }, 0)).error).toContain('changed')
    expect(data.focusSession).toBeUndefined()
    expect((await controller.setSession({ ...entry, action: 'start' }, start.receipt.revision)).ok).toBe(true)
    expect(data.focusSession).not.toHaveProperty('name')
  })
})

describe('space review and atomic replacement', () => {
  const at = (hour: number) => new Date(2026, 0, 5, hour).valueOf()
  const catalog = sanitizePack(pack)
  const period = { policyId: 'strict-no-ai', days: [1], start: '09:00', end: '12:00' }
  const plan = { version: 2, windows: [period] }
  const file = (schedule: object | null = plan, settings: object = {}) =>
    writeBrowserSpace('Private desk', catalog, normalizeState({ activePolicyId: 'focus', ...settings }), schedule, at(10))
  async function fixture(initial: Record<string, unknown> = {}) {
    const mock = browser(initial)
    let now = at(10)
    const controller = createController(mock.api, { loadBundled: bundled, now: () => now })
    expect((await controller.start()).ok).toBe(true)
    const stage = async (raw: string) => ({ file: raw, key: (await prepareSpace(raw, catalog, mock.data, now)).key })
    return { ...mock, controller, stage, setHour: (hour: number) => { now = at(hour) } }
  }

  it('checks policy and schedule together, even when a scheduled preset hides the changed base', async () => {
    const { api, controller, data, rules, stage, setHour } = await fixture({ mustBlock: ['chatgpt.com'] })
    const checked = await stage(file(plan, { mustWork: ['personal.test'] }))
    const result = await controller.applySpace(checked)
    expect(result).toMatchObject({ ok: true, receipt: { kind: 'import', revision: 2 } })
    expect(data).toMatchObject({
      activePolicyId: 'focus', focusSchedule: plan, mustBlock: ['chatgpt.com'], mustWork: ['personal.test'],
      appliedState: { activePolicyId: 'strict-no-ai', normal: { activePolicyId: 'focus' } },
    })
    expect(JSON.stringify(data)).not.toContain('Private desk')
    expect(JSON.stringify(data.receipt)).not.toContain('personal.test')
    expect(api.declarativeNetRequest.updateDynamicRules).toHaveBeenCalledTimes(1)
    expect(api.alarms.create).toHaveBeenCalledWith(SCHEDULE_ALARM, { when: at(10) + 1800000, periodInMinutes: 30 })
    setHour(12)
    expect((await controller.reconcile()).ok).toBe(true)
    expect(data.appliedState).toMatchObject({ activePolicyId: 'focus' })
    expect(rules().some(r => r.condition?.urlFilter === '||cursor.com^')).toBe(false)
  })

  it('replaces a running schedule or disables it without an intermediate policy write', async () => {
    const { controller, data, api, stage } = await fixture({ focusSchedule: plan })
    const updated = { version: 2, windows: [{ ...period, end: '17:00', policyId: 'focus' }] }
    const next = await stage(file(updated))
    api.storage.local.set.mockClear()
    expect((await controller.applySpace(next)).ok).toBe(true)
    expect(api.storage.local.set.mock.calls.filter(([write]) => write.focusSchedule || write.activePolicyId)).toEqual([
      [expect.objectContaining({ activePolicyId: 'focus', focusSchedule: updated, weeklyTemplate: null })],
    ])
    expect((await controller.applySpace(await stage(file(null)))).ok).toBe(true)
    expect(data.focusSchedule).toBeNull()
    expect(data.weeklyTemplate).toEqual(updated)
    expect(api.alarms.clear).toHaveBeenCalledWith(SCHEDULE_ALARM)
    expect(data.previousState).toBeNull()
  })

  it('refuses a conflict in inactive hours and keeps existing local checks intact', async () => {
    const { controller, data, rules, stage } = await fixture({ activePolicyId: 'focus', mustWork: ['cursor.com'] })
    const initial = rules()
    const conflict = await stage(file({ version: 2, windows: [{ ...period, days: [2] }] }))
    expect((await controller.applySpace(conflict)).error).toContain('Window 1')
    expect(data.mustWork).toEqual(['cursor.com'])
    expect(data.focusSchedule).toBeUndefined()
    expect(data.receipt).toMatchObject({ revision: 1 })
    expect(rules()).toEqual(initial)
  })

  it('binds approval to the exact document and both sides of the current time boundary', async () => {
    const { controller, stage, setHour, data } = await fixture()
    const checked = await stage(file())
    expect((await controller.applySpace({ file: file(null), key: checked.key })).ok).toBe(false)
    expect((await controller.applySpace({ file: file() })).ok).toBe(false)
    expect((await controller.applySpace({ file: '{' })).ok).toBe(false)
    setHour(12)
    expect((await controller.applySpace(checked)).error).toContain('changed')
    expect(data.receipt).toMatchObject({ revision: 1 })
  })

  it('rejects a stale review after future hours change with identical current rules and next alarm', async () => {
    const { controller, stage, api, data } = await fixture({ focusSchedule: plan })
    const checked = await stage(file(null))
    const other = { version: 2, windows: [period, { ...period, days: [5] }] }
    data.focusSchedule = other
    expect((await controller.applySpace(checked)).error).toContain('changed')
    expect(api.declarativeNetRequest.updateDynamicRules).toHaveBeenCalledTimes(1)
    expect(data.focusSchedule).toEqual(other)
  })

  it('serializes two approvals and refuses to replace an active focus session', async () => {
    const { controller, stage } = await fixture()
    const checked = await stage(file())
    const first = controller.applySpace(checked)
    const second = controller.applySpace(checked)
    expect((await first).ok).toBe(true)
    expect((await second).ok).toBe(false)
    const next = await stage(file(null))
    expect((await controller.setSession({ action: 'start', minutes: 25, domains: ['focus.test'], policyId: null })).ok).toBe(true)
    expect((await controller.applySpace(next)).error).toContain('focus session')
  })

  it.each(['write', 'readback', 'clock', 'edit', 'alarm'])('restores the previous rules and schedule on %s failure', async failure => {
    const { controller, stage, api, data, rules, setHour } = await fixture({ focusSchedule: plan })
    const current = rules()
    const next = await stage(file(null))
    const dnr = api.declarativeNetRequest
    if (failure === 'write') {
      api.storage.local.set.mockImplementationOnce(async values => { Object.assign(data, values) })
        .mockRejectedValueOnce(Error('no space'))
    }
    if (failure === 'readback') dnr.getDynamicRules.mockResolvedValueOnce(current).mockResolvedValueOnce([])
    if (failure === 'alarm') api.alarms.clear.mockRejectedValueOnce(Error('alarm unavailable'))
    if (failure === 'clock' || failure === 'edit') {
      const replace = dnr.updateDynamicRules.getMockImplementation()!
      dnr.updateDynamicRules.mockImplementationOnce(async request => {
        if (failure === 'clock') setHour(12)
        else data.mustBlock = ['chatgpt.com']
        return replace(request)
      })
    }
    expect((await controller.applySpace(next)).error).toContain('Previous rules confirmed')
    expect(data.focusSchedule).toEqual(plan)
    expect(data.receipt).toMatchObject({ revision: 1 })
    expect(data.enforcementStatus).toBe('error')
    expect(rules()).toEqual(current)
    if (failure === 'edit') expect(data.mustBlock).toEqual(['chatgpt.com'])
    expect((await controller.apply()).ok).toBe(true)
  })

  it('exports only portable preferences, including custom switches and exact www checks', async () => {
    const state = normalizeState({ activePolicyId: 'custom', mustWork: ['www.kept.test'],
      enabledCategories: { chat: false }, strictMode: true, paused: true, allowDomains: ['allowed.test'] })
    const raw = writeBrowserSpace(' Study ', catalog, { ...state, token: 'token123' }, null)
    const doc = readSpaceFile(raw, catalog)
    expect(doc.name).toBe('Study')
    expect(doc.week).toBeNull()
    expect(doc.policy.settings).toMatchObject({
      activePolicyId: 'custom', mustWork: ['www.kept.test'], enabledCategories: { chat: false },
      strictMode: true, allowDomains: ['allowed.test'],
    })
    expect(raw).not.toMatch(/token123|paused|resumeAt|accessPass|focusSession|receipt/)
  })
})
