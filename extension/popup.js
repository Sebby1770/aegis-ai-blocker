import { loadActivePack } from './controller.js'
import { toValidDomain } from './pack-validate.js'
import { DEFAULT_STATE, MAX_EXCEPTIONS, normalizeState } from './state.js'

const byId = (id) => document.getElementById(id)
const modesEl = byId('modes')
const statusEl = byId('status')
const countEl = byId('count')
const pauseEl = byId('pause')
const durationEl = byId('pause-duration')
const packEl = byId('pack')
const refreshEl = byId('refresh')
let renderRevision = 0
let modeSignature = ''
const chipSignatures = {}
let writeQueue = Promise.resolve()

function notice(message) {
  byId('notice').textContent = message
  byId('notice').hidden = !message
}

// Serialize every read-modify-write in this popup, including different forms
// and chip removals. A second edit cannot overwrite a still-pending first edit.
function mutate(operation) {
  const result = writeQueue.then(operation)
  writeQueue = result.catch(() => notice('Could not save your changes. Please try again.'))
  return result
}

function renderModes(pack, state) {
  const signature = JSON.stringify([pack.policies, state.activePolicyId])
  if (modeSignature === signature) return
  modeSignature = signature
  const focusedPolicy = modesEl.contains(document.activeElement) ? document.activeElement.dataset.policyId : null
  modesEl.replaceChildren()
  for (const policy of pack.policies) {
    const selected = policy.id === state.activePolicyId
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `mode ${selected ? 'selected' : ''}`
    button.dataset.policyId = policy.id
    button.setAttribute('aria-pressed', String(selected))
    const name = document.createElement('strong')
    name.textContent = policy.name
    const tagline = document.createElement('small')
    tagline.textContent = policy.tagline
    const tick = document.createElement('span')
    tick.className = 'mode-check'
    tick.setAttribute('aria-hidden', 'true')
    tick.textContent = selected ? '✓' : ''
    button.append(name, tagline, tick)
    button.addEventListener('click', () => {
      void mutate(() => chrome.storage.local.set({ activePolicyId: policy.id, paused: false, resumeAt: null })).catch(() => {})
    })
    modesEl.append(button)
    if (policy.id === focusedPolicy) button.focus()
  }
}

function renderChips(listEl, domains, storageKey) {
  const signature = JSON.stringify(domains)
  if (chipSignatures[storageKey] === signature) return
  chipSignatures[storageKey] = signature
  listEl.replaceChildren()
  if (domains.length === 0) {
    const empty = document.createElement('span')
    empty.className = 'chips-empty'
    empty.textContent = 'No exceptions added.'
    listEl.append(empty)
    return
  }
  for (const domain of domains) {
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.className = 'chip'
    chip.title = `Remove ${domain}`
    chip.setAttribute('aria-label', `Remove ${domain}`)
    chip.textContent = `${domain} ×`
    chip.addEventListener('click', () => {
      chip.disabled = true
      void mutate(async () => {
        const state = normalizeState(await chrome.storage.local.get(DEFAULT_STATE))
        await chrome.storage.local.set({ [storageKey]: state[storageKey].filter((entry) => entry !== domain) })
      }).catch(() => { chip.disabled = false })
    })
    listEl.append(chip)
  }
}

function wireExceptionForm(kind) {
  const form = byId(`${kind}-form`)
  const input = byId(`${kind}-input`)
  const storageKey = `${kind}Domains`
  const otherKey = kind === 'allow' ? 'blockDomains' : 'allowDomains'
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const domain = toValidDomain(input.value)
    if (!domain) {
      input.setCustomValidity('Enter a domain like example.com')
      input.reportValidity()
      return
    }
    input.setCustomValidity('')
    input.disabled = true
    form.querySelector('button').disabled = true
    try {
      const added = await mutate(async () => {
        const state = normalizeState(await chrome.storage.local.get(DEFAULT_STATE))
        const list = state[storageKey]
        if (list.includes(domain)) { notice('That domain is already in this list.'); return false }
        if (list.length >= MAX_EXCEPTIONS) { notice(`You can save up to ${MAX_EXCEPTIONS} exceptions per list.`); return false }
        if (kind === 'block' && state.allowDomains.includes(domain)) {
          notice('This domain is always allowed. Remove its allow exception before blocking it.')
          return false
        }
        await chrome.storage.local.set({
          [storageKey]: [...list, domain],
          [otherKey]: state[otherKey].filter((entry) => entry !== domain),
        })
        notice('')
        return true
      })
      if (added) input.value = ''
    } catch {
      // mutate displays a recoverable error; preserve the user's input.
    } finally {
      input.disabled = false
      form.querySelector('button').disabled = false
      input.focus()
    }
  })
  input.addEventListener('input', () => input.setCustomValidity(''))
}

async function render() {
  const revision = ++renderRevision
  try {
    const [pack, stored] = await Promise.all([
      loadActivePack(chrome),
      chrome.storage.local.get({ ...DEFAULT_STATE, enforcementStatus: '', enforcementError: '', appliedState: null, blockedCount: 0, packVersion: '', packCheckedAt: '', refreshStatus: '' }),
    ])
    if (revision !== renderRevision) return
    const state = normalizeState(stored)
    renderModes(pack, state)
    renderChips(byId('allow-list'), state.allowDomains, 'allowDomains')
    renderChips(byId('block-list'), state.blockDomains, 'blockDomains')
    byId('exception-count').textContent = String(state.allowDomains.length + state.blockDomains.length)
    const applied = stored.appliedState
    const pending = stored.enforcementStatus === 'applying' || !applied || Object.keys(DEFAULT_STATE).some((key) => JSON.stringify(state[key]) !== JSON.stringify(applied[key]))
    const failed = stored.enforcementStatus === 'error'
    const paused = Boolean(applied?.paused)
    byId('protection').dataset.state = failed ? 'error' : pending ? 'pending' : paused ? 'paused' : 'active'
    statusEl.textContent = failed ? 'Changes not applied' : pending ? 'Applying your settings…' : paused ? 'Policy paused' : 'Browser protection active'
    countEl.textContent = applied ? `${stored.blockedCount} domain rules applied` : 'Waiting for confirmation'
    const resumes = paused && applied.resumeAt ? ` Resumes at ${new Date(applied.resumeAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : ''
    byId('status-detail').textContent = paused
      ? `${stored.blockedCount > 0 ? 'Your custom blocks remain active.' : 'No domains are currently blocked by Aegis.'}${resumes || ' Resume whenever you are ready.'}`
      : 'Rules apply to new requests in this browser. Reload an already-open page after changing policies.'
    pauseEl.textContent = state.paused ? 'Resume now' : 'Pause policy'
    durationEl.hidden = state.paused
    byId('error').hidden = !failed
    byId('error-message').textContent = stored.enforcementError
    packEl.textContent = `Rule pack ${stored.packVersion || pack.version}`
    const checked = Date.parse(stored.packCheckedAt)
    byId('freshness').textContent = stored.refreshStatus === 'error'
      ? 'Update check failed. Current pack retained.'
      : stored.refreshStatus === 'checking'
        ? 'Checking for updates…'
        : Number.isFinite(checked) ? `Checked ${new Date(checked).toLocaleDateString()}` : 'Bundled rules · checks every 6 hours'
  } catch {
    statusEl.textContent = 'Protection status unavailable'
    byId('protection').dataset.state = 'error'
    notice('Could not read your browser settings. Reopen the popup to try again.')
  }
}

pauseEl.addEventListener('click', () => {
  pauseEl.disabled = true
  const minutes = Number(durationEl.value)
  void mutate(async () => {
    const state = normalizeState(await chrome.storage.local.get(DEFAULT_STATE))
    await chrome.storage.local.set({ paused: !state.paused, resumeAt: state.paused || minutes === 0 ? null : Date.now() + minutes * 60000 })
  }).catch(() => {}).finally(() => { pauseEl.disabled = false })
})

async function request(type, button) {
  button.disabled = true
  try {
    const result = await chrome.runtime.sendMessage({ type })
    if (!result?.ok) notice(result?.error || 'The request did not complete. Please try again.')
    else notice(type === 'aegis:refresh' ? 'Update check complete.' : '')
  } catch {
    notice('The background worker is unavailable. Reload the extension and try again.')
  } finally {
    button.disabled = false
    await render()
  }
}

refreshEl.addEventListener('click', () => { void request('aegis:refresh', refreshEl) })
byId('retry').addEventListener('click', () => { void request('aegis:retry', byId('retry')) })
wireExceptionForm('allow')
wireExceptionForm('block')
chrome.storage.onChanged.addListener((_changes, area) => { if (area === 'local') void render() })
void render()
// Reconcile a stale/expired pause on popup open as well as alarms and startup.
void request('aegis:retry', pauseEl)
