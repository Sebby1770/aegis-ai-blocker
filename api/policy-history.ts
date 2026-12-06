import { guardRequest, requestId, sendError } from './_lib/http.js'
import { logEvent } from './_lib/log.js'
import { historyCommand } from './_lib/policy-history.js'
import { authenticateBearer, supabaseAdmin } from './_lib/supabase.js'
import type { ApiRequest, ApiResponse } from './_lib/types.js'

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (
    !(await guardRequest(req, res, {
      method: ['GET', 'POST'],
      rateLimit: { name: 'policy-history', limit: 30, windowMs: 60_000 },
    }))
  )
    return

  try {
    const user = await authenticateBearer(req.headers.authorization)
    if (!user) return sendError(res, 401, 'unauthorized')

    let command
    try {
      command = await historyCommand(req)
    } catch (error) {
      if (error instanceof Error && error.message === 'request_too_large') {
        return sendError(res, 413, 'request_too_large')
      }
      return sendError(res, 400, 'invalid_request')
    }

    const { data, error } = await supabaseAdmin().rpc('manage_policy_history', {
      ...command,
      p_user_id: user.id,
    })
    if (error || !Array.isArray(data)) throw new Error('history_unavailable')
    return res.status(200).json({ entries: data })
  } catch {
    // Neither exception lists nor names belong in request logs.
    logEvent('error', 'policy_history_unavailable', { requestId: requestId(res) })
    return sendError(res, 503, 'policy_history_unavailable')
  }
}
