import { z } from 'zod'
import { readSpaceFile, MAX_SPACE_BYTES } from '../extension/space-file.js'
import pack from '../extension/rules/pack.json' with { type: 'json' }
import { guardRequest, readJsonBody, requestId, sendError } from './_lib/http.js'
import { logEvent } from './_lib/log.js'
import { authenticateBearer, supabaseAdmin } from './_lib/supabase.js'
import type { ApiRequest, ApiResponse } from './_lib/types.js'

const slot = z.int().min(1).max(6)
const revision = z.int().min(1).max(2147483647)
const base = z.int().min(0).max(2147483646)
const updatedAt = z.iso.datetime({ offset: true })
const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('compare'),
    refs: z
      .array(z.strictObject({ slot, base: revision }))
      .min(1)
      .max(6)
      .refine((items) => new Set(items.map((item) => item.slot)).size === items.length),
  }),
  z.strictObject({ action: z.literal('open'), slot, base }),
  z.strictObject({ action: z.literal('save'), slot, base, document: z.unknown() }),
  z.strictObject({ action: z.literal('delete'), slot, base }),
])
const index = z.strictObject({
  slots: z
    .array(
      z.strictObject({
        slot,
        revision,
        updatedAt,
        name: z.string().min(1).max(48).nullable(),
        pack: z.string().min(1).max(100).nullable(),
      }),
    )
    .max(6),
})
const record = z.strictObject({ slot, revision, updatedAt, document: z.unknown() })
const comparison = z.strictObject({ records: z.array(record).min(1).max(6) })

function accountDocument(value: unknown) {
  const doc = readSpaceFile(JSON.stringify(value), pack)
  if ('mustWork' in doc.policy.settings || 'mustBlock' in doc.policy.settings)
    throw Error('Checks stay on device')
  return doc
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (
    !(await guardRequest(req, res, {
      method: ['GET', 'POST'],
      rateLimit: { name: 'spaces', limit: 45, windowMs: 60000 },
    }))
  )
    return
  try {
    const user = await authenticateBearer(req.headers.authorization)
    if (!user) return sendError(res, 401, 'unauthorized')
    if (new URL(req.url ?? '/', 'https://local.invalid').search)
      return sendError(res, 400, 'invalid_request')
    let input
    try {
      if (req.method === 'GET') input = { action: 'list' } as const
      else {
        const raw = command.parse(await readJsonBody(req, MAX_SPACE_BYTES + 256))
        input = raw.action === 'save' ? { ...raw, document: accountDocument(raw.document) } : raw
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'request_too_large')
        return sendError(res, 413, 'request_too_large')
      return sendError(res, 400, 'invalid_space')
    }
    const db = supabaseAdmin()
    const { data, error } =
      input.action === 'compare'
        ? await db.rpc('compare_spaces', { p_user_id: user.id, p_refs: input.refs })
        : await db.rpc('manage_space', { p_user_id: user.id, p_command: input })
    if (error) throw error
    if (data?.error === 'revision_conflict') return sendError(res, 409, 'revision_conflict')
    if (input.action === 'list') return res.status(200).json(index.parse(data))
    if (input.action === 'compare') {
      const { refs } = input
      const { records } = comparison.parse(data)
      if (records.length !== refs.length) throw Error()
      // Confirm all receipts and documents before sending any private contents.
      const verified = records.map((item, i) => {
        if (item.slot !== refs[i].slot || item.revision !== refs[i].base) throw Error()
        return { ...item, document: accountDocument(item.document) }
      })
      return res.status(200).json({ records: verified })
    }
    const result = record.parse(data)
    if (
      result.slot !== input.slot ||
      result.revision !== input.base + Number(input.action !== 'open')
    )
      throw Error()
    if (input.action === 'delete' && result.document !== null) throw Error()
    const document = input.action === 'delete' ? null : accountDocument(result.document)
    return res.status(200).json({ ...result, document })
  } catch {
    logEvent('error', 'space_unavailable', { requestId: requestId(res) })
    return sendError(res, 503, 'space_unavailable')
  }
}
