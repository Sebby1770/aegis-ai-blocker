import { z } from 'zod'
import {
  createPolicyBackup,
  MAX_BACKUP_BYTES,
  parsePolicyBackup,
  type PolicyImport,
} from '../../src/lib/policy-backup.js'
import { readJsonBody } from './http.js'
import { supabaseAdmin } from './supabase.js'
import type { ApiRequest } from './types.js'

const mutation = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('save'),
    name: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine((name) => !/\p{Cc}/u.test(name)),
    requestId: z.uuid(),
    backup: z.object({}).loose(),
  }),
  z.strictObject({ action: z.literal('delete'), id: z.uuid() }),
])

export async function historyCommand(req: ApiRequest) {
  if (req.method === 'GET') return { p_action: 'list' }

  const body = mutation.parse(await readJsonBody(req, MAX_BACKUP_BYTES + 1024))
  if (body.action === 'delete') return { p_action: 'delete', p_id: body.id }

  return {
    p_action: 'save',
    p_id: body.requestId,
    p_name: body.name,
    p_backup: accountBackup(body.backup),
  }
}

export function accountBackup(backup: unknown) {
  const raw = JSON.stringify(backup)
  if (Buffer.byteLength(raw) > MAX_BACKUP_BYTES) throw new Error('request_too_large')
  const parsed = parsePolicyBackup(raw)
  // An unattended save must never silently remove settings. Older imports can
  // first be reviewed locally, then saved using the current rule pack.
  if (parsed.warnings.length || parsed.settings.mustWork || parsed.settings.mustBlock)
    throw new Error('incompatible_backup')
  const canonical = createPolicyBackup(parsed.settings, new Date(parsed.createdAt))
  if (Buffer.byteLength(canonical) > MAX_BACKUP_BYTES) throw new Error('request_too_large')
  return JSON.parse(canonical)
}

export async function getPolicyBackup(userId: string, id: string): Promise<PolicyImport | null> {
  const { data, error } = await supabaseAdmin()
    .from('policy_history')
    .select('backup')
    .eq('user_id', userId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data?.backup ? parsePolicyBackup(JSON.stringify(data.backup)) : null
}

const cursorShape = z.strictObject({
  createdAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
})

const historyQuery = z.union([
  z.strictObject({ v: z.literal('2'), id: z.uuid() }),
  z.strictObject({
    v: z.literal('2'),
    limit: z
      .string()
      .regex(/^(?:[1-9]|10)$/)
      .optional(),
    cursor: z
      .string()
      .max(256)
      .regex(/^[A-Za-z0-9_-]+$/)
      .optional(),
  }),
])

export function historyPage(req: ApiRequest) {
  const query = new URL(req.url ?? '/', 'https://local.invalid').searchParams
  if (!query.size) return null
  if (new Set(query.keys()).size !== query.size) throw new Error('invalid_query')
  const page = historyQuery.parse(Object.fromEntries(query))
  if (req.method === 'POST' && query.size > 1) throw new Error('invalid_query')
  if ('id' in page) return { id: page.id }
  const cursor = page.cursor
    ? cursorShape.parse(JSON.parse(Buffer.from(page.cursor, 'base64url').toString()))
    : null
  return { limit: Number(page.limit ?? 10), cursor }
}

export async function singleHistoryEntry(userId: string, id: string) {
  const { data, error } = await supabaseAdmin()
    .from('policy_history')
    .select('id,name,createdAt:created_at,backup')
    .eq('user_id', userId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data?.backup ? data : null
}

export function metadataPage(rows: unknown[], limit: number) {
  // Project only these three fields even if the upstream query changes.
  const entries = z.array(cursorShape.extend({ name: z.string().max(80) }).strip()).parse(rows.slice(0, limit))
  const last = entries.at(-1)
  const nextCursor =
    rows.length > limit && last
      ? Buffer.from(JSON.stringify({ id: last.id, createdAt: last.createdAt })).toString('base64url')
      : null
  return { entries, nextCursor }
}
