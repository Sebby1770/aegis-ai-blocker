import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto'
import { z } from 'zod'
import { MAX_BACKUP_BYTES } from '../../src/lib/policy-backup.js'
import { readJsonBody } from './http.js'
import { accountBackup } from './policy-history.js'
import type { ApiRequest } from './types.js'

const revision = z.int().min(1).max(100)
const publish = { operationId: z.uuid(), base: z.int().min(0).max(100) }
const owner = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('status') }),
  z.strictObject({ action: z.literal('read'), revision }),
  z.strictObject({
    action: z.literal('pair'),
    code: z.hex().length(32),
    label: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .regex(/^[^\p{Cc}]+$/u),
  }),
  z.strictObject({ action: z.literal('revoke'), deviceId: z.uuid() }),
  z.strictObject({ action: z.literal('publish'), ...publish, backup: z.looseObject({}) }),
  z.strictObject({ action: z.literal('restore'), ...publish, source: revision }),
  z.strictObject({ action: z.literal('assign'), revision, deviceIds: z.array(z.uuid()).min(1).max(100) }),
  z.strictObject({ action: z.literal('pause') }),
  z.strictObject({ action: z.literal('resume') }),
  z.strictObject({ action: z.literal('erase'), confirm: z.literal('DELETE PILOT') }),
])

const hash = (value: string) => createHash('sha256').update(value.toLowerCase()).digest('hex')

export async function ownerCommand(req: ApiRequest) {
  const command = owner.parse(await readJsonBody(req, MAX_BACKUP_BYTES + 1024))
  if (command.action === 'pair') {
    return {
      action: 'pair',
      codeHash: hash(command.code),
      label: command.label,
      approval: randomBytes(4).toString('hex'),
    }
  }
  if (command.action === 'publish') {
    const backup = accountBackup(command.backup)
    if (backup.settings.allowDomains.length > 500 || backup.settings.blockDomains.length > 500) {
      throw new Error('extension_limit')
    }
    return { ...command, backup }
  }
  return command
}

const envelope = z.strictObject({
  publicKey: z.base64url().length(122),
  payload: z.string().max(1024),
  signature: z.base64url().length(86),
})
const device = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('begin'), at: z.int() }),
  z.strictObject({ action: z.literal('confirm'), at: z.int(), approval: z.hex().length(8) }),
  z.strictObject({ action: z.literal('poll'), at: z.int(), known: z.int().min(0).max(100) }),
  z.strictObject({ action: z.literal('forget'), at: z.int() }),
  z.strictObject({
    action: z.literal('ack'),
    at: z.int(),
    revision,
    checkedAt: z.int(),
    result: z.enum(['applied', 'declined', 'failed']),
    digest: z.hex().length(64).nullable(),
    adapter: z.string().regex(/^\d{1,5}(?:\.\d{1,5}){1,3}$/),
  }),
])

// The browser signs the exact UTF-8 bytes. Parse only after verification.
// Every enrolled key has a server-enforced, strictly increasing timestamp.
export async function deviceCommand(req: ApiRequest) {
  const { publicKey, payload, signature } = envelope.parse(await readJsonBody(req))
  const key = createPublicKey({ format: 'der', type: 'spki', key: Buffer.from(publicKey, 'base64url') })
  if (
    key.asymmetricKeyType !== 'ec' ||
    key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' ||
    key.export({ format: 'der', type: 'spki' }).toString('base64url') !== publicKey ||
    !verify(
      'sha256',
      Buffer.from('Aegis pilot v1\n' + payload),
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    )
  ) {
    throw new Error('invalid_proof')
  }
  const command = device.parse(JSON.parse(payload))
  if (Math.abs(Date.now() - command.at) > 120_000) throw new Error('expired_proof')
  if (command.action === 'ack') {
    if (
      (command.result === 'applied') !== !!command.digest ||
      command.checkedAt > command.at ||
      command.at - command.checkedAt > 120_000
    )
      throw new Error('invalid_receipt')
  }
  const code = command.action === 'begin' ? randomBytes(16).toString('hex') : null
  return {
    code,
    args: { p_key: publicKey, p_command: code ? { ...command, codeHash: hash(code) } : command },
  }
}
