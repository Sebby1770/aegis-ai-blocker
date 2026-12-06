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

  const raw = JSON.stringify(body.backup)
  if (Buffer.byteLength(raw) > MAX_BACKUP_BYTES) throw new Error('request_too_large')
  const parsed = parsePolicyBackup(raw)
  // An unattended save must never silently remove settings. Older imports can
  // first be reviewed locally, then saved using the current rule pack.
  if (parsed.warnings.length) throw new Error('incompatible_backup')
  const canonical = createPolicyBackup(parsed.settings, new Date(parsed.createdAt))
  if (Buffer.byteLength(canonical) > MAX_BACKUP_BYTES) throw new Error('request_too_large')
  return {
    p_action: 'save',
    p_id: body.requestId,
    p_name: body.name,
    p_backup: JSON.parse(canonical),
  }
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
