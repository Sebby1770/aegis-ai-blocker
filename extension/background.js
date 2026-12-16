import { RELEASE_KEYS } from './config.js'
import { createController, REFRESH_ALARM, RESUME_ALARM, SCHEDULE_ALARM, SESSION_ALARM, SETTINGS_KEYS } from './controller.js'

const controller = createController(chrome)

chrome.runtime.onInstalled.addListener(() => { void controller.start() })
chrome.runtime.onStartup.addListener(() => { void controller.start() })

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REFRESH_ALARM && Object.keys(RELEASE_KEYS).length) void controller.refresh()
  if (alarm.name === RESUME_ALARM || alarm.name === SCHEDULE_ALARM || alarm.name === SESSION_ALARM) void controller.reconcile()
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS_KEYS.some((key) => key in changes)) {
    void controller.apply()
  }
})

// Refresh belongs to the worker, so closing the popup cannot interrupt it.
chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  const operations = new Map([
    ['aegis:retry', controller.apply],
    ['aegis:reconcile', controller.reconcile],
    ['aegis:session', () => controller.setSession(message.raw)],
    ['aegis:schedule', () => controller.setSchedule(message.raw)],
    ['aegis:refresh', controller.refresh],
    ['aegis:undo', controller.undo],
    ['aegis:discard', controller.discard],
    ['aegis:import', () => controller.importPolicy(message.raw)],
  ])
  const operation = operations.get(message?.type)
  if (!operation || _sender.id !== chrome.runtime.id) return false
  operation().then(respond, () => respond({ ok: false, error: 'The background worker could not complete this request.' }))
  return true
})
