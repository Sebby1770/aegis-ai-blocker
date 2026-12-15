import { describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
// @ts-expect-error — extension modules deliberately run as plain JavaScript
import { createController, loadActivePack, REFRESH_ALARM, RESUME_ALARM, SCHEDULE_ALARM } from './controller.js'
// @ts-expect-error — extension modules deliberately run as plain JavaScript
import { normalizeState, MAX_EXCEPTIONS } from './state.js'
// @ts-expect-error — extension modules deliberately run as plain JavaScript
import { sanitizePack } from './pack-validate.js'
// @ts-expect-error — shared plain JavaScript clock logic
import { readSchedule, scheduleWindow } from './schedule.js'
import pack from './rules/pack.json'

type Rule = { id: number; condition?: { urlFilter: string }; action?: { type: string } }

function browser(initial: Record<string, unknown> = {}) {
  const data = { ...initial }
  let rules: Rule[] = []
  const api = {
    storage: { local: {
      get: vi.fn(async (defaults: Record<string, unknown>) => Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, key in data ? data[key] : fallback]))),
      set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(data, values) }),
    } },
    declarativeNetRequest: {
      getDynamicRules: vi.fn(async () => rules),
      updateDynamicRules: vi.fn(async ({ addRules }: { addRules: Rule[]; removeRuleIds: number[] }) => { rules = addRules }),
    },
    alarms: { create: vi.fn(async () => {}), clear: vi.fn(async () => true) },
    action: { setBadgeText: vi.fn(async () => {}), setBadgeBackgroundColor: vi.fn(async () => {}) },
  }
  return { api, data, rules: () => rules }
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
    expect(scheduleWindow(monday, at(14, 8, 59) + 59_900)).toEqual({ active: false, next: at(14, 9) })
    expect(scheduleWindow(monday, at(14, 9))).toEqual({ active: true, next: at(14, 17) })
    expect(scheduleWindow(monday, at(14, 17))).toEqual({ active: false, next: at(21, 9) })
  })

  it('assigns the early hours of an overnight window to the previous weekday', () => {
    const overnight = { ...monday, days: [6], start: '22:15', end: '02:30' }
    expect(scheduleWindow(overnight, at(12, 1)).active).toBe(false)
    expect(scheduleWindow(overnight, at(12, 23))).toEqual({ active: true, next: at(13, 2, 30) })
    expect(scheduleWindow(overnight, at(13, 1))).toEqual({ active: true, next: at(13, 2, 30) })
    expect(scheduleWindow(overnight, at(13, 2, 30))).toEqual({ active: false, next: at(19, 22, 15) })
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
    expect(data.focusSchedule).toEqual(monday)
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
    expect(data.focusSchedule).toEqual(monday)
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
