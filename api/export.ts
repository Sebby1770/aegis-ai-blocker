import { createHash } from 'node:crypto'
import { z } from 'zod'
import { buildInventory, buildKit, inventoryBytes, parseKit } from '../src/lib/export-kit.js'
import { guardRequest, requestId, sendError } from './_lib/http.js'
import { getPolicyBackup } from './_lib/policy-history.js'
import { logEvent } from './_lib/log.js'
import { authenticateBearer, supabaseAdmin, writeAuditLog } from './_lib/supabase.js'
import type { ApiRequest, ApiResponse } from './_lib/types.js'
import {
  buildExport,
  extensionForFormat,
  getActiveDomains,
  rulePack,
  resolveRules,
} from '../src/lib/blocklists.js'

const querySchema = z
  .object({
    format: z.enum(['adguard', 'hosts', 'dnsmasq', 'plain', 'safari']).optional(),
    strict: z.enum(['0', '1']).optional(),
    policyId: z.uuid().optional(),
    metadata: z.literal('1').optional(),
    inventory: z.literal('1').optional(),
    kit: z.string().max(64).transform(parseKit).optional(),
  })
  .strict()
  .refine(
    ({ inventory, format, kit, metadata }) =>
      !inventory || (!format && kit === undefined && !metadata),
  )
  .refine((query) => !query.policyId || query.strict === undefined)
  .refine(
    ({ kit, metadata, format }) => kit === undefined || (kit !== null && !metadata && !format),
  )

const allCategoriesEnabled = Object.fromEntries(
  rulePack.categories.map((category) => [category.id, true]),
)

// If-Match needs a strong tag. If-None-Match permits weak comparison on GET.
// Opaque tags may contain a comma. Parse whole quoted tags.
function matchesValidator(header: string | undefined, etag: string, strong = false) {
  if (!header) return false
  if (header.trim() === '*') return true
  const tag = /[\t ]*(W\/)?("[!#-~\x80-\xff]*")[\t ]*(,|$)/y
  let matches = false
  while (tag.lastIndex < header.length) {
    const token = tag.exec(header)
    if (!token) return false
    if (token[2] === etag && (!strong || !token[1])) matches = true
    if (token[3] && tag.lastIndex === header.length) return false
  }
  return matches
}

// Canonical, server-side rule downloads for licensed accounts. The dashboard
// generates files in the browser for instant UX; this endpoint exists for
// automation — curl, router cron jobs, and shortcuts that want the latest
// pack without a browser session.
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (
    !(await guardRequest(req, res, {
      method: 'GET',
      rateLimit: { name: 'export', limit: 30, windowMs: 60_000 },
    }))
  ) {
    return
  }

  try {
    const user = await authenticateBearer(req.headers.authorization)

    if (!user) {
      return sendError(res, 401, 'unauthorized')
    }

    const url = new URL(req.url ?? '/', 'http://localhost')
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams))

    if (!parsed.success || new Set(url.searchParams.keys()).size !== url.searchParams.size) {
      return sendError(res, 400, 'invalid_request')
    }

    const { data: license, error: licenseError } = await supabaseAdmin()
      .from('lifetime_licenses')
      .select('id')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle()

    if (licenseError) {
      throw licenseError
    }

    if (!license) {
      return sendError(res, 403, 'license_required')
    }

    const { policyId } = parsed.data
    const saved = policyId ? await getPolicyBackup(user.id, policyId) : null
    if (policyId && !saved) return sendError(res, 404, 'policy_not_found')

    if (saved?.settings.mustWork || saved?.settings.mustBlock)
      return sendError(res, 409, 'local_requirements')
    const format = parsed.data.format ?? saved?.settings.exportFormat ?? 'adguard'
    const strict = saved?.settings.strictMode ?? parsed.data.strict === '1'
    const { blocked, allowed } = saved
      ? resolveRules(saved.settings)
      : { blocked: getActiveDomains(allCategoriesEnabled, strict), allowed: [] }
    const { kit, inventory } = parsed.data
    const file = inventory
      ? Buffer.from(inventoryBytes(await buildInventory({ blocked, allowed })))
      : kit
        ? Buffer.from((await buildKit({ blocked, allowed }, kit)).bytes)
        : Buffer.from(buildExport(format, blocked, allowed), 'utf8')
    const fileDigest = createHash('sha256').update(file).digest()
    const metadata = parsed.data.metadata === '1'
    // Metadata describes the downloadable bytes. Its own JSON is a different
    // representation with independent validators. Comments do not count as rules.
    const body = metadata
      ? Buffer.from(
          JSON.stringify({
            schema: 1,
            format,
            packVersion: rulePack.version,
            bytes: file.length,
            sha256: fileDigest.toString('hex'),
            rules: {
              block: format === 'hosts' ? blocked.length * 2 : blocked.length,
              allow: format === 'plain' || format === 'hosts' ? 0 : allowed.length,
            },
          }),
          'utf8',
        )
      : file
    const digest = metadata ? createHash('sha256').update(body).digest() : fileDigest
    const etag = '"' + digest.toString('hex') + '"'
    // Resolve ownership and entitlement before any fingerprint comparison.
    const condition = req.headers['if-match']
    if (condition !== undefined && !matchesValidator(condition, etag, true)) {
      return sendError(res, 412, 'export_changed')
    }
    const unchanged = matchesValidator(req.headers['if-none-match'], etag)
    const filename = kit
      ? 'aegis-rules.zip'
      : `aegis-ai-blocker-${format}${strict ? '-strict' : ''}.${extensionForFormat(format)}`

    await writeAuditLog({
      actor: 'api',
      action: unchanged
        ? 'export.unchanged'
        : inventory
          ? 'export.inventory'
          : metadata
            ? 'export.metadata'
            : 'export.downloaded',
      subjectType: 'rule_pack',
      subjectId: rulePack.version,
      userId: user.id,
      metadata: {
        ...(inventory ? {} : kit ? { formats: kit.join(',') } : { format }),
        strict,
        savedPolicy: Boolean(saved),
      },
    })

    res.setHeader('Cache-Control', 'private, no-store, no-transform')
    res.setHeader('Vary', 'Origin, Authorization')
    res.setHeader('X-Rule-Pack-Version', rulePack.version)
    res.setHeader('Access-Control-Expose-Headers', 'ETag, Content-Digest, X-Rule-Pack-Version')
    res.setHeader('ETag', etag)
    if (unchanged) return res.status(304).end()

    res.setHeader('Content-Digest', 'sha-256=:' + digest.toString('base64') + ':')
    res.setHeader('Content-Length', body.length)
    res.setHeader(
      'Content-Type',
      kit
        ? 'application/zip'
        : inventory || metadata || format === 'safari'
          ? 'application/json; charset=utf-8'
          : 'text/plain; charset=utf-8',
    )
    if (!inventory && !metadata)
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.statusCode = 200
    res.end(body)
    return
  } catch {
    logEvent('error', 'export_failed', { requestId: requestId(res) })
    return sendError(res, 500, 'export_failed')
  }
}
