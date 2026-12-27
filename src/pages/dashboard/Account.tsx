import { useState } from 'react'
import { getSupabase } from '../../lib/supabase'
import { STORAGE_KEY } from '../../lib/rules-storage'
import { changeWorkspace, guest, libraryKey, resetKey, spaceKey } from '../../lib/workspace'
import { CheckCircle2, KeyRound, LifeBuoy, ReceiptText, ScrollText } from 'lucide-react'
import { Link } from '../../components/Link'
import { MagicLinkForm } from '../../components/MagicLinkForm'
import { useSaas } from '../../lib/saas-context'

export function Account() {
  const {
    configured,
    session,
    userEmail,
    licensed,
    checkoutLoading,
    startCheckout,
    refreshEntitlement,
    signOut,
  } = useSaas()

  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [clearing, setClearing] = useState(false)
  async function clearBrowser() {
    setClearing(true)
    try {
      const supabase=await getSupabase()
      if (supabase) {
        const { error } = await supabase.auth.signOut({ scope: 'local' })
        if (error) throw error
      }
      function clear() {
        localStorage.removeItem(STORAGE_KEY)
        localStorage.removeItem(libraryKey)
        localStorage.removeItem(spaceKey)
        localStorage.setItem(resetKey, crypto.randomUUID())
      }
      if (navigator.locks) await navigator.locks.request(libraryKey, clear)
      else clear()
      location.replace('/app')
    } catch {
      setError(
        'Could not confirm clearing. Close other Aegis tabs and clear this site’s data in browser settings.',
      )
      setClearing(false)
    }
  }
  return (
    <>
      <header className="topbar">
        <div>
          <h1>Your account</h1>
          <p className="topbar-copy">
            Sign-in, license, and billing — all tied to one email address.
          </p>
        </div>
      </header>

      <section className="content-grid account-grid">
        <section className="panel" aria-label="Account">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Account</p>
              <h2>{session ? 'Signed in' : 'Sign in'}</h2>
            </div>
            <KeyRound size={20} />
          </div>

          {guest ? (
            <p className="muted-copy">Sign-in is disabled during a guest session.</p>
          ) : !configured ? (
            <p className="muted-copy">Paid accounts are not connected in this local preview yet.</p>
          ) : session ? (
            <div className="account-stack">
              <p className="signed-in-copy">Signed in as {userEmail}</p>
              <div className={`license-badge ${licensed ? 'active' : ''}`}>
                {licensed ? 'Lifetime license active' : 'No active license'}
              </div>
              <div className="button-row">
                {licensed ? (
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => void refreshEntitlement()}
                  >
                    Refresh license
                  </button>
                ) : (
                  <button
                    className="primary-button"
                    type="button"
                    onClick={() => void startCheckout()}
                  >
                    {checkoutLoading ? 'Starting…' : 'Buy lifetime access'}
                  </button>
                )}
                <button className="secondary-button" type="button" onClick={() => void signOut()}>
                  Sign out
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="muted-copy">
                We email you a one-time sign-in link — no password to remember or leak.
              </p>
              <MagicLinkForm />
              <section className="panel account-stack" aria-label="Workspace privacy">
                <h2>{guest ? 'Guest workspace' : 'Workspace privacy'}</h2>
                <p className="muted-copy">
                  Guest mode keeps its own draft and copies in memory until reload or exit. Your
                  regular workspace remains accessible when you exit. Clear it before sharing your
                  device.
                </p>
                <div className="button-row">
                  <button
                    className="secondary-button"
                    onClick={() => {
                      try {
                        changeWorkspace()
                      } catch {
                        setError('Enable session storage to switch workspaces.')
                      }
                    }}
                  >
                    {guest ? 'Exit guest session' : 'Start guest session'}
                  </button>
                  {!guest && (
                    <button className="secondary-button" onClick={() => setConfirm(true)}>
                      Sign out and clear this browser
                    </button>
                  )}
                </div>
                {confirm && (
                  <div className="account-stack">
                    <p>
                      Clear your local draft, requirements, exceptions and saved browser copies?
                      This signs out the current session. Account copies, downloaded files and
                      installed device rules stay in place.
                    </p>
                    <div className="button-row">
                      <button
                        className="primary-button"
                        disabled={clearing}
                        onClick={() => void clearBrowser()}
                      >
                        Clear local data
                      </button>
                      <button
                        className="secondary-button"
                        disabled={clearing}
                        onClick={() => setConfirm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {error && <p role="alert">{error}</p>}
              </section>
            </>
          )}
        </section>

        <section className="panel" aria-label="Help">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Help</p>
              <h2>Need a hand?</h2>
            </div>
            <CheckCircle2 size={20} />
          </div>

          <div className="help-links">
            {import.meta.env.VITE_AEGIS_PILOT_ENABLED === 'true' && !guest && (
              <Link to="/app/pilot" className="help-link">
                <CheckCircle2 size={18} />
                <span>
                  <strong>Browser pilot</strong>
                  <small>Pair profiles and review staged changes</small>
                </span>
              </Link>
            )}
            <Link to="/support" className="help-link">
              <LifeBuoy size={18} />
              <span>
                <strong>Support</strong>
                <small>Quick fixes, contact, and service requests</small>
              </span>
            </Link>
            <Link to="/refunds" className="help-link">
              <ReceiptText size={18} />
              <span>
                <strong>Refund policy</strong>
                <small>14 days, no hoops — refunds deactivate the license</small>
              </span>
            </Link>
            <Link to="/changelog" className="help-link">
              <ScrollText size={18} />
              <span>
                <strong>Changelog</strong>
                <small>What changed in the latest rule pack</small>
              </span>
            </Link>
          </div>
        </section>
      </section>
      <section className="panel account-stack" aria-label="Workspace privacy">
        <h2>{guest ? 'Guest workspace' : 'Workspace privacy'}</h2>
        <p className="muted-copy">
          Guest mode keeps its own draft and copies in memory until reload or exit. Your regular
          workspace remains accessible when you exit. Clear it before sharing your device.
        </p>
        <div className="button-row">
          <button
            className="secondary-button"
            onClick={() => {
              try {
                changeWorkspace()
              } catch {
                setError('Enable session storage to switch workspaces.')
              }
            }}
          >
            {guest ? 'Exit guest session' : 'Start guest session'}
          </button>
          {!guest && (
            <button className="secondary-button" onClick={() => setConfirm(true)}>
              Sign out and clear this browser
            </button>
          )}
        </div>
        {confirm && (
          <div className="account-stack">
            <p>
              Clear your local draft, requirements, exceptions and saved browser copies? This signs
              out the current session. Account copies, downloaded files and installed device rules
              stay in place.
            </p>
            <div className="button-row">
              <button
                className="primary-button"
                disabled={clearing}
                onClick={() => void clearBrowser()}
              >
                Clear local data
              </button>
              <button
                className="secondary-button"
                disabled={clearing}
                onClick={() => setConfirm(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    </>
  )
}
