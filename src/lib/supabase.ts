import { guest } from './workspace'
import type { Session, SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const isSupabaseConfigured = !guest && Boolean(supabaseUrl && supabaseKey)

// Share one in-flight client between subscribers. Guest tabs and local-only
// builds never request it. A failed module load can be retried after reconnect.
let loading: Promise<SupabaseClient> | undefined
export async function getSupabase() {
  if (!isSupabaseConfigured) return null
  loading ??= import('@supabase/supabase-js')
    .then(({ createClient }) =>
      createClient(supabaseUrl!, supabaseKey!, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      }),
    )
    .catch((error) => {
      loading = undefined
      throw error
    })
  return loading
}

export type SaaSSession = Session
