import { guardRequest, requestId, sendError } from './_lib/http.js'
import { logEvent } from './_lib/log.js'
import { ownerCommand } from './_lib/pilot.js'
import { authenticateBearer, supabaseAdmin } from './_lib/supabase.js'
import type { ApiRequest, ApiResponse } from './_lib/types.js'

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (process.env.AEGIS_PILOT_ENABLED !== 'true') return sendError(res, 404, 'pilot_disabled')
  if (
    !(await guardRequest(req, res, {
      method: 'POST',
      rateLimit: { name: 'pilot', limit: 60, windowMs: 60_000 },
    }))
  )
    return
  try {
    const user = await authenticateBearer(req.headers.authorization)
    if (!user) return sendError(res, 401, 'unauthorized')
    let command
    try {
      command = await ownerCommand(req)
    } catch (error) {
      if (error instanceof Error && error.message === 'request_too_large')
        return sendError(res, 413, 'request_too_large')
      return sendError(res, 400, 'invalid_request')
    }
    const { data, error } = await supabaseAdmin().rpc('pilot_owner', { p_user_id: user.id, p_command: command })
    if (error || !data) throw new Error('storage')
    if (data.error === 'missing') return sendError(res, 404, 'pilot_not_found')
    if (data.error) return sendError(res, 409, data.error)
    return res.status(200).json(data)
  } catch {
    logEvent('error', 'pilot_unavailable', { requestId: requestId(res) })
    return sendError(res, 503, 'pilot_unavailable')
  }
}
