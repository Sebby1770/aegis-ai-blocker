import { z } from 'zod'
import { guardRequest, readJsonBody, requestId, sendError } from './_lib/http.js'
import { authenticateBearer, supabaseAdmin } from './_lib/supabase.js'
import { logEvent } from './_lib/log.js'
import type { ApiRequest, ApiResponse } from './_lib/types.js'
import { validateWeek, weekDocument, MAX_WEEK_BYTES } from '../extension/week-file.js'
import pack from '../extension/rules/pack.json' with { type: 'json' }

const base = z.int().min(0).max(2147483646)
const edit = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('save'), base, plan: z.unknown() }),
  z.strictObject({ action: z.literal('delete'), base }),
])
const state = z.strictObject({
  revision: z.int().nonnegative(),
  plan: z.nullable(z.record(z.string(), z.unknown())),
  updatedAt: z.iso.datetime({ offset: true }).nullable(),
})

function canonical(plan: unknown) {
  return weekDocument(validateWeek(plan, pack), pack)
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (
    !(await guardRequest(req, res, {
      method: ['GET', 'POST'],
      rateLimit: { name: 'week-plan', limit: 30, windowMs: 60_000 },
    }))
  )
    return

  try {
    const user = await authenticateBearer(req.headers.authorization)
    if (!user) return sendError(res, 401, 'unauthorized')
    let command
    try {
      if (new URL(req.url ?? '/', 'https://local.invalid').search)
        return sendError(res, 400, 'invalid_request')
      if (req.method === 'GET') command = { action: 'read' }
      else {
        const input = edit.parse(await readJsonBody(req, MAX_WEEK_BYTES))
        command = input.action === 'save' ? { ...input, plan: canonical(input.plan) } : input
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'request_too_large')
        return sendError(res, 413, 'request_too_large')
      return sendError(res, 400, 'invalid_week_plan')
    }
    const { data, error } = await supabaseAdmin().rpc('manage_week_plan', {
      p_user_id: user.id,
      p_command: command,
    })
    if (error) throw error
    if (data?.error === 'revision_conflict') return sendError(res, 409, 'revision_conflict')
    const { plan, revision, updatedAt } = state.parse(data)
    // Allow the owner to delete or overwrite a plan after a catalog change.
    // Never return an obsolete or malformed payload as a usable schedule.
    if (plan && plan.rulePackVersion !== pack.version)
      return res.status(200).json({ revision, updatedAt, plan: null, incompatible: true })
    return res.status(200).json({ revision, updatedAt, plan: plan && canonical(plan) })
  } catch {
    logEvent('error', 'week_plan_unavailable', { requestId: requestId(res) })
    return sendError(res, 503, 'week_plan_unavailable')
  }
}
