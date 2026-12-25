import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SaasContext, type Entitlement, type SaasContextValue } from './saas-context'
import { isSupabaseConfigured, getSupabase, type SaaSSession } from './supabase'

export function SaasProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SaaSSession | null>(null)
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null)
  const [authLoading, setAuthLoading] = useState(false)
  const [checkoutLoading, setCheckoutLoading] = useState(false)
  const [toast, setToast] = useState('')
  const currentSession = useRef<SaaSSession | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)

  const showToast = useCallback((message: string) => {
    window.clearTimeout(toastTimer.current)
    setToast(message)
    toastTimer.current = window.setTimeout(() => setToast(''), 2400)
  }, [])

  const refreshEntitlement = useCallback(async () => {
    if (!session) {
      return false
    }

    try {
      const response = await fetch('/api/entitlement', {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      })

      if (!response.ok) {
        return false
      }

      const next = (await response.json()) as Entitlement
      if (currentSession.current !== session) return false
      setEntitlement(next)
      return next.licensed
    } catch {
      return false
    }
  }, [session])

  useEffect(() => {
    if (!isSupabaseConfigured) return
    let active = true
    let unsubscribe: (() => void) | undefined
    const connect = async () => {
      try {
        const supabase = await getSupabase()
        if (!active || !supabase || unsubscribe) return
        // The initial session is delivered by the subscription too. An
        // independent getSession() can arrive after a sign-out.
        const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (!active) return
          currentSession.current = nextSession
          setSession(nextSession)
          setEntitlement(null)
        })
        unsubscribe = () => data.subscription.unsubscribe()
      } catch {
        if (active) showToast('Account unavailable. Local planning still works.')
      }
    }
    void connect()
    window.addEventListener('online', connect)
    return () => {
      active = false
      unsubscribe?.()
      window.removeEventListener('online', connect)
    }
  }, [showToast])

  useEffect(() => {
    if (!session) {
      return
    }

    const timer = window.setTimeout(() => {
      void refreshEntitlement()
    }, 0)

    return () => window.clearTimeout(timer)
  }, [refreshEntitlement, session])

  const sendMagicLink = useCallback(
    async (email: string) => {
      if (!isSupabaseConfigured) {
        showToast('Sign-in is unavailable in this preview. You can still plan locally.')
        return
      }

      setAuthLoading(true)
      try {
        const supabase = await getSupabase()
        if (!supabase) throw Error()
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: window.location.origin + '/app' },
        })
        showToast(error ? 'Sign-in link failed' : 'Check your email for the sign-in link')
      } catch {
        showToast('Could not request a link. Check your connection and try again.')
      } finally {
        setAuthLoading(false)
      }
    },
    [showToast],
  )

  const signOut = useCallback(async () => {
    try {
      const client = await getSupabase()
      if (!client || (await client.auth.signOut()).error) throw Error()
      setEntitlement(null)
      showToast('Signed out')
    } catch {
      showToast('Sign-out could not be confirmed. Check your connection and try again.')
    }
  }, [showToast])

  const startCheckout = useCallback(async () => {
    if (!isSupabaseConfigured) {
      showToast('Purchases are unavailable in this preview. Use the planner for free.')
      return
    }

    if (!session) {
      showToast('Sign in before checkout')
      return
    }

    setCheckoutLoading(true)

    try {
      const response = await fetch('/api/create-checkout-session', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          successPath: '/app?checkout=success',
          cancelPath: '/app?checkout=cancelled',
        }),
      })

      if (!response.ok) {
        showToast('Checkout could not start')
        return
      }

      const data = (await response.json()) as { url?: string; alreadyLicensed?: boolean }

      if (currentSession.current !== session) return
      if (data.alreadyLicensed) {
        await refreshEntitlement()
        showToast('Lifetime access already active')
        return
      }

      if (data.url) {
        window.location.assign(data.url)
      }
    } catch {
      showToast('Checkout could not start')
    } finally {
      setCheckoutLoading(false)
    }
  }, [refreshEntitlement, session, showToast])

  const value = useMemo<SaasContextValue>(
    () => ({
      configured: isSupabaseConfigured,
      session,
      userEmail: session?.user.email ?? '',
      entitlement,
      licensed: Boolean(entitlement?.licensed),
      authLoading,
      checkoutLoading,
      toast,
      showToast,
      sendMagicLink,
      signOut,
      startCheckout,
      refreshEntitlement,
    }),
    [
      session,
      entitlement,
      authLoading,
      checkoutLoading,
      toast,
      showToast,
      sendMagicLink,
      signOut,
      startCheckout,
      refreshEntitlement,
    ],
  )

  return <SaasContext.Provider value={value}>{children}</SaasContext.Provider>
}
