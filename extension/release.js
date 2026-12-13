import { RELEASE_KEYS } from './config.js'
import { readCappedText, sanitizePack } from './pack-validate.js'

const encoder = new TextEncoder()
const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))

export async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

// Sign the exact serialized manifest. The immutable payload is addressed by
// its hash and included in the envelope so promotion requires no further I/O.
export async function verifyRelease(envelope, {
  keys = RELEASE_KEYS, client = chrome.runtime.getManifest().version, now = Date.now(), installed = false,
} = {}) {
  try {
    const { manifest, signature, payload } = envelope
    if (typeof manifest !== 'string' || manifest.length > 1024 || typeof payload !== 'string' ||
        typeof signature !== 'string' || signature.length !== 88) return null
    const meta = JSON.parse(manifest)
    if (meta.schema !== 1 || !Object.hasOwn(keys, meta.key) ||
        !Number.isSafeInteger(meta.counter) || meta.counter < 1 ||
        !Number.isSafeInteger(meta.expires) || (!installed && meta.expires <= now) ||
        typeof meta.minimum !== 'string' || !/^\d{1,5}(\.\d{1,5}){2}$/.test(meta.minimum) ||
        meta.minimum.localeCompare(client, 'en', { numeric: true }) > 0) return null
    const key = await crypto.subtle.importKey('raw', decode(keys[meta.key]), 'Ed25519', false, ['verify'])
    if (!await crypto.subtle.verify('Ed25519', key, decode(signature), encoder.encode(manifest))) return null
    if (await sha256(payload) !== meta.digest) return null
    const raw = JSON.parse(payload)
    const pack = sanitizePack(raw)
    // A signed release must validate in full. Dropping even one invalid
    // domain or category would silently change the signed policy.
    if (!pack || !/^\d{4}\.\d{2}\.\d{2}$/.test(pack.version) ||
        pack.policies.length !== raw.policies.length || pack.services.length !== raw.services.length ||
        new Set(pack.policies.map(p => p.id)).size !== pack.policies.length ||
        pack.policies.some((p,i) => JSON.stringify(p.block) !== JSON.stringify(raw.policies[i].block)) ||
        pack.services.some((s,i) => s.strictOnly !== raw.services[i].strictOnly ||
          JSON.stringify(s.domains) !== JSON.stringify(raw.services[i].domains))) return null
    return { pack, meta, envelope }
  } catch {
    return null
  }
}

export async function fetchRelease(url) {
  if (!Object.keys(RELEASE_KEYS).length) return null
  const response = await fetch(url, {
    cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) return null
  const text = await readCappedText(response)
  return text ? verifyRelease(JSON.parse(text)) : null
}
