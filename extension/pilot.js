import { openPilotStore } from './pilot-store.js'
import { loadActivePack } from './controller.js'
import { inspectPolicy } from './enforce.js'
import { importPolicy } from './state.js'

const el = (id) => document.getElementById(id)
const encode = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
const db = await openPilotStore()
// IndexedDB stores a structured clone of the non-exportable key. Never
// serialize the signing key into a backup or synchronized browser storage.
async function profileStore(operation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('profile', 'readwrite')
    const request = operation(tx.objectStore('profile'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}

let profile = await profileStore((store) => store.get('active'))
let proposal = null
let previousTime = 0
function render() {
  el('start').hidden = !!profile
  el('pair').hidden = !profile?.code
  el('linked').hidden = !profile
  el('paired').hidden = !profile?.paired
  el('preview').hidden = !proposal
  el('server').textContent = profile?.origin || ''
  el('code').textContent = profile?.code || ''
}

async function save(next) {
  await profileStore((store) => (next ? store.put(next, 'active') : store.delete('active')))
  profile = next
  proposal = null
  el('approval').value = ''
  render()
  // The user could have approved a pass while the pairing request was in flight.
  if (next && (await chrome.storage.session.get('accessPass')).accessPass) {
    const result = await chrome.runtime.sendMessage({ type: 'aegis:reconcile' })
    if (!result?.ok) throw new Error('Review temporary access in the Aegis popup before continuing.')
  }
}

async function send(command, identity = profile) {
  previousTime = Math.max(Date.now(), previousTime + 1)
  const payload = JSON.stringify({ ...command, at: previousTime })
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    identity.key,
    new TextEncoder().encode('Aegis pilot v1\n' + payload),
  )
  const response = await fetch(identity.origin + '/api/pilot-device', {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({ publicKey: identity.publicKey, payload, signature: encode(signature) }),
  })
  if (!response.ok)
    throw new Error('Pairing or assignment has changed. Check the dashboard, confirmation code and device clock.')
  return response.json()
}

function on(id, operation) {
  el(id).onclick = async () => {
    const buttons = [...document.querySelectorAll('button')]
    buttons.forEach((button) => {
      button.disabled = true
    })
    el('message').textContent = 'Checking…'
    try {
      el('message').textContent = await operation()
    } catch (error) {
      el('message').textContent =
        error.name === 'TypeError'
          ? 'Cannot reach the pilot. Check the dashboard address and connection.'
          : error.message
    } finally {
      buttons.forEach((button) => {
        button.disabled = false
      })
      el('apply').disabled = !proposal?.ready
    }
  }
}

on('begin', async () => {
  if ((await chrome.storage.session.get('accessPass')).accessPass)
    return 'End the access pass in the Aegis popup before pairing.'
  const url = new URL(el('origin').value.trim())
  if (
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    throw new Error('Use the HTTPS address without a path, credentials or query.')
  }
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const identity = {
    key: pair.privateKey,
    publicKey: encode(await crypto.subtle.exportKey('spki', pair.publicKey)),
    origin: url.origin,
  }
  const { code } = await send({ action: 'begin' }, identity)
  if (!/^[a-f0-9]{32}$/.test(code)) throw new Error('The dashboard did not issue a valid code.')
  await save({ ...identity, code })
  return 'Waiting for confirmation. Disconnect to start over if the code expires.'
})

on('confirm', async () => {
  const approval = el('approval').value.trim().toLowerCase()
  if (!/^[a-f0-9]{8}$/.test(approval)) throw new Error('Enter all eight characters.')
  const result = await send({ action: 'confirm', approval })
  if (!result.paired) throw new Error('Pairing failed. Check your code.')
  await save({ ...profile, code: null, paired: true })
  return 'Paired. No browser rules have changed.'
})

on('forget', async () => {
  const removed = await send({ action: 'forget' })
    .then((result) => result.removed)
    .catch(() => false)
  await save(null)
  return removed
    ? 'Disconnected. Browser rules are unchanged.'
    : 'Local key deleted. Revoke this profile in the dashboard too.'
})

on('check', async () => {
  proposal = null
  render()
  const data = await send({ action: 'poll', known: 0 })
  if (data.paused) return 'The pilot is paused. Current browser rules are unchanged.'
  if (!data.backup) return 'No policy is assigned to this browser.'
  if (['failed', 'declined'].includes(data.result)) return 'A new revision is needed before trying again.'
  proposal = { ...data, ready: false }
  el('title').textContent = 'Revision ' + data.revision
  el('scope').textContent = ''
  el('rules').textContent = ''
  el('conflicts').textContent = ''
  render()
  const pack = await loadActivePack(chrome)
  const local = await chrome.storage.local.get(['mustWork', 'mustBlock', 'focusSchedule', 'focusSession', 'receipt'])
  if ((await chrome.storage.session.get('accessPass')).accessPass)
    return 'End the access pass in the Aegis popup, then check again.'
  if (local.focusSession) return 'End your focus session in the Aegis popup, then check again.'
  if (local.focusSchedule) return 'Turn off the weekly schedule in the Aegis popup, then check again.'
  const state = importPolicy(JSON.stringify(data.backup), pack, local)
  const { resolved, conflicts } = inspectPolicy(pack, state)
  el('scope').textContent =
    state.activePolicyId +
    ' · ' +
    resolved.blocked.length +
    ' blocked domains · ' +
    resolved.allowed.length +
    ' allowed. Each rule covers its subdomains.'
  el('rules').textContent = ['Allowed', ...resolved.allowed, '', 'Blocked', ...resolved.blocked].join('\n')
  el('conflicts').textContent = conflicts
    .map((c) => c.host + (c.key === 'mustWork' ? ' must stay available.' : ' must stay blocked.'))
    .join(' ')
  proposal.localRevision = local.receipt?.revision
  proposal.ready = conflicts.length === 0
  return proposal.ready ? 'Ready for review. No changes yet.' : 'Resolve local conflicts before applying.'
})

async function decide(approve) {
  if (!proposal || (approve && !proposal.ready)) return 'Review a proposal first.'
  const { revision, backup, localRevision } = proposal
  proposal = null
  render()
  // Confirm the assignment is still current at approval time.
  const current = await send({ action: 'poll', known: revision })
  if (current.paused || current.revision !== revision || ['failed', 'declined'].includes(current.result)) {
    return 'The assignment changed. Review it again.'
  }
  const report = approve
    ? await chrome.runtime.sendMessage({ type: 'aegis:import', raw: JSON.stringify(backup), revision: localRevision })
    : null
  const receipt = report?.ok ? report.receipt : null
  const result = receipt ? 'applied' : approve ? 'failed' : 'declined'
  const message = receipt
    ? 'Browser rules applied and read back.'
    : approve
      ? 'Apply failed. Check the Aegis popup.'
      : 'Declined. Rules unchanged.'
  try {
    await send({
      action: 'ack',
      revision,
      result,
      adapter: chrome.runtime.getManifest().version,
      checkedAt: receipt ? Date.parse(receipt.checkedAt) : Date.now(),
      digest: receipt?.digest || null,
    })
    return message + ' Dashboard updated.'
  } catch {
    return message + ' Dashboard receipt unconfirmed. Check the assignment again.'
  }
}

on('apply', () => decide(true))
on('decline', () => decide(false))
render()
