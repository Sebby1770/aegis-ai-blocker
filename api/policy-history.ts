import { guardRequest, requestId, sendError } from './_lib/http.js'
import { logEvent } from './_lib/log.js'
import { historyCommand, historyPage, metadataPage, singleHistoryEntry } from './_lib/policy-history.js'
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

    let command, page
    try {
      page = historyPage(req)
      command = await historyCommand(req)
    } catch (error) {
      if (error instanceof Error && error.message === 'request_too_large') {
        return sendError(res, 413, 'request_too_large')
      }
      return sendError(res, 400, 'invalid_request')
    }

    if (page && 'id' in page && page.id) {
      const entry = await singleHistoryEntry(user.id, page.id)
      if (!entry) return sendError(res, 404, 'policy_not_found')
      return res.status(200).json({ entry })
    }
    const { data, error } = await supabaseAdmin().rpc(page ? 'policy_history_page' : 'manage_policy_history', {
      ...(page && {
        p_limit: page.limit,
        p_before: page.cursor?.createdAt ?? null,
        p_before_id: page.cursor?.id ?? null,
      }),
      ...command,
      p_user_id: user.id,
    })
    if (error || !Array.isArray(data)) throw new Error('history_unavailable')
    return res.status(200).json(page ? metadataPage(data, page.limit ?? 10) : { entries: data })
  } catch {
    // Neither exception lists nor names belong in request logs.
    logEvent('error', 'policy_history_unavailable', { requestId: requestId(res) })
    return sendError(res, 503, 'policy_history_unavailable')
  }
}
