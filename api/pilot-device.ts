import { guardRequest, requestId, sendError } from './_lib/http.js'
import { logEvent } from './_lib/log.js'
import { deviceCommand } from './_lib/pilot.js'
import { supabaseAdmin } from './_lib/supabase.js'
import type { ApiRequest, ApiResponse } from './_lib/types.js'

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const origin = process.env.AEGIS_EXTENSION_ORIGIN
  if (process.env.AEGIS_PILOT_ENABLED !== 'true' || !origin || !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) {
    return sendError(res, 404, 'pilot_disabled')
  }
  if (req.headers.origin !== origin) return sendError(res, 403, 'origin_not_allowed')
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Vary', 'Origin')
  if (
    !(await guardRequest(req, res, {
      method: 'POST',
      enforceOrigin: false,
      rateLimit: { name: 'pilot-device', limit: 180, windowMs: 60_000 },
    }))
  )
    return
  try {
    const proof = await deviceCommand(req).catch(() => null)
    if (!proof) return sendError(res, 401, 'invalid_proof')
    const { data, error } = await supabaseAdmin().rpc('pilot_device', proof.args)
    if (error || !data) throw new Error('storage')
    if (data.error) return sendError(res, 409, 'pairing_or_revision_changed')
    return res.status(200).json(proof.code ? { ...data, code: proof.code } : data)
  } catch {
    logEvent('error', 'pilot_device_unavailable', { requestId: requestId(res) })
    return sendError(res, 503, 'pilot_device_unavailable')
  }
}
