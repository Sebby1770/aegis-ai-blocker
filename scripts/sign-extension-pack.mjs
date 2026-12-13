import { readFile, writeFile } from 'node:fs/promises'
import { createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { sha256, verifyRelease } from '../extension/release.js'
import { MAX_PACK_BYTES } from '../extension/pack-validate.js'

const [privatePath, key, counter, expires, minimum, out] = process.argv.slice(2)
if (!privatePath || !/^[a-z0-9-]{1,40}$/.test(key) || !out) {
  throw new Error('Usage: node scripts/sign-extension-pack.mjs <offline-key.pem> <key-id> <counter> <ISO-expiry> <minimum-version> <new-output.json>')
}
const privateKey = createPrivateKey(await readFile(privatePath))
if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 signing key')
const publicKey = createPublicKey(privateKey).export({ format: 'jwk' })
const keys = { [key]: Buffer.from(publicKey.x, 'base64url').toString('base64') }
const payload = await readFile('extension/rules/pack.json', 'utf8')
const manifest = JSON.stringify({
  schema: 1, key, counter: Number(counter), expires: Date.parse(expires), minimum, digest: await sha256(payload),
})
const signature = sign(null, Buffer.from(manifest), privateKey).toString('base64')
const envelope = { manifest, signature, payload }
const raw = JSON.stringify(envelope)
const client = JSON.parse(await readFile('extension/manifest.json', 'utf8')).version
if (Buffer.byteLength(raw) > MAX_PACK_BYTES || !(await verifyRelease(envelope, { keys, client }))) {
  throw new Error('Release could not be verified. Check the pack, counter, expiry and minimum client version.')
}
await writeFile(out, raw, { flag: 'wx' })
console.log('Pin this public key in a reviewed extension build before publishing:', keys)
