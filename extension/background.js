import { createController, REFRESH_ALARM, RESUME_ALARM, SETTINGS_KEYS } from './controller.js'

const controller = createController(chrome)

chrome.runtime.onInstalled.addListener(() => { void controller.start() })
chrome.runtime.onStartup.addListener(() => { void controller.start() })

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REFRESH_ALARM) void controller.refresh()
  if (alarm.name === RESUME_ALARM) void controller.apply()
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS_KEYS.some((key) => key in changes)) {
    void controller.apply()
  }
})

// Refresh belongs to the worker, so closing the popup cannot interrupt it.
chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.type !== 'aegis:retry' && message?.type !== 'aegis:refresh') return false
  const operation = message.type === 'aegis:refresh' ? controller.refresh() : controller.apply()
  operation.then(respond, () => respond({ ok: false, error: 'The background worker could not complete this request.' }))
  return true
})
