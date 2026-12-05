import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Check,
  CircleHelp,
  CirclePower,
  Clock3,
  Info,
  ListFilter,
  LoaderCircle,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { rulePack, toValidDomain } from '../lib/blocklists'
import { policies, matchPolicyId, settingsForPolicy } from '../lib/policies'
import {
  loadSettings,
  serializeSettings,
  type RulesSettings,
} from '../lib/rules-storage'
import {
  checkDesktopDomain,
  desktopDomains,
  sameDomains,
} from './desktop-rules'
import type { DesktopStatus } from './types'

const storageKey = 'aegis.desktop.preferences.v1'
type View = 'protection' | 'exceptions' | 'help'

export function DesktopApp() {
  const [view, setView] = useState<View>('protection')
  const [settings, setSettings] = useState<RulesSettings>(() => {
    const saved = loadSettings(() => localStorage.getItem(storageKey))
    return { ...saved, activePolicyId: matchPolicyId(saved) }
  })
  const [status, setStatus] = useState<DesktopStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [query, setQuery] = useState('chatgpt.com')
  const [allowDraft, setAllowDraft] = useState('')
  const [blockDraft, setBlockDraft] = useState('')
  const bridge = window.aegisDesktop
  const selectedDomains = desktopDomains(settings)
  const pending =
    status?.enabled && !sameDomains(selectedDomains, status.domains)
  const selectedPolicy = policies.find(
    (policy) => policy.id === settings.activePolicyId,
  )
  const test = checkDesktopDomain(query, status?.domains ?? [])

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, serializeSettings(settings))
    } catch {
      /* Preferences remain usable for this app session. */
    }
  }, [settings])

  useEffect(() => {
    let current = true
    if (!bridge) return
    bridge
      .getStatus()
      .then((next) => {
        if (current) {
          setStatus(next)
          setError(next.error ?? '')
        }
      })
      .catch(() => {
        if (current)
          setError('Could not read protection status. Try checking again.')
      })
    return () => {
      current = false
    }
  }, [bridge])

  async function action(kind: 'apply' | 'disable' | 'check') {
    if (!bridge || busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const next =
        kind === 'apply'
          ? await bridge.apply(selectedDomains)
          : kind === 'disable'
            ? await bridge.disable()
            : await bridge.getStatus()
      setStatus(next)
      if (next.error) setError(next.error)
      else
        setMessage(
          kind === 'apply'
            ? 'Your rules have been applied. Reopen any site that was already loaded.'
            : kind === 'disable'
              ? 'Aegis rules have been removed from this computer.'
              : 'Protection status checked.',
        )
    } catch {
      setError(
        'The request could not finish. Check the permission dialog and try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  function choosePolicy(id: string) {
    const policy = policies.find((entry) => entry.id === id)
    if (policy)
      setSettings((current) => ({
        ...settingsForPolicy(policy, current.exportFormat),
        allowDomains: current.allowDomains,
        blockDomains: current.blockDomains,
      }))
    setMessage('')
    setError('')
  }

  function addException(kind: 'allow' | 'block', value: string) {
    const domain = toValidDomain(value)
    if (!domain) {
      setError('Enter a valid domain or website address, like example.com.')
      return
    }
    if (settings.allowDomains.length + settings.blockDomains.length >= 500) {
      setError(
        'You can save up to 500 personal exceptions. Remove one before adding another.',
      )
      return
    }
    if (
      kind === 'block' &&
      settings.allowDomains.some(
        (allow) => domain === allow || domain.endsWith(`.${allow}`),
      )
    ) {
      setError(
        'An allow exception covers this domain. Remove that exception before blocking it.',
      )
      return
    }
    setSettings((current) =>
      kind === 'allow'
        ? {
            ...current,
            allowDomains: [...new Set([...current.allowDomains, domain])],
            blockDomains: current.blockDomains.filter(
              (entry) => entry !== domain && !entry.endsWith(`.${domain}`),
            ),
          }
        : {
            ...current,
            blockDomains: [...new Set([...current.blockDomains, domain])],
          },
    )
    if (kind === 'allow') setAllowDraft('')
    else setBlockDraft('')
    setError('')
    setMessage('Exception saved. Apply your changes to update protection.')
  }

  return (
    <div className="desktop-shell">
      <aside className="desktop-sidebar">
        <div className="desktop-brand">
          <ShieldCheck size={29} />
          <span>
            aegis<span>.</span>
          </span>
        </div>
        <p className="desktop-caption">YOUR SPACE. YOUR RULES.</p>
        <nav aria-label="App navigation">
          {(
            [
              { id: 'protection', label: 'Protection', Icon: Shield },
              { id: 'exceptions', label: 'Exceptions', Icon: ListFilter },
              { id: 'help', label: 'Setup & help', Icon: CircleHelp },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={view === id ? 'page' : undefined}
              onClick={() => setView(id)}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </nav>
        <div className="desktop-local">
          <Monitor size={19} />
          <strong>
            {status?.platform === 'win32'
              ? 'This Windows PC'
              : status?.platform === 'darwin'
                ? 'This Mac'
                : 'This computer'}
          </strong>
          <p>
            Your settings stay on this device.
            <br />
            No browsing history collected.
          </p>
        </div>
        <div className="desktop-version">
          Aegis {status?.version ?? 'Desktop'}
          <span>Rule pack {rulePack.version}</span>
        </div>
      </aside>
      <main className="desktop-main">
        <header className="desktop-topline">
          <span>PERSONAL PROTECTION</span>
          <span>ON THIS COMPUTER</span>
        </header>
        {status?.demo && (
          <div className="desktop-notice demo">
            <Info size={17} />
            Preview mode · no system settings are changed.
          </div>
        )}
        {!bridge && (
          <div className="desktop-notice error" role="alert">
            Open Aegis from the installed desktop app to control protection. A
            browser preview cannot change this computer’s rules.
          </div>
        )}
        {error && (
          <div className="desktop-notice error" role="alert">
            <Info size={17} />
            {error}
          </div>
        )}
        {message && (
          <p className="desktop-feedback" role="status">
            {message}
          </p>
        )}
        <div className="desktop-title">
          <p className="desktop-eyebrow">
            {view === 'help' ? 'A SIMPLE START' : 'MAKE ROOM FOR WHAT MATTERS'}
          </p>
          <h1>
            {view === 'protection'
              ? 'Your attention is yours.'
              : view === 'exceptions'
                ? 'Make it your own.'
                : 'Install. Choose. Switch on.'}
          </h1>
          <p>
            {view === 'protection'
              ? 'A quieter computer starts with a boundary you choose.'
              : view === 'exceptions'
                ? 'Keep the tools you need. Block the ones you don’t.'
                : 'Everything you need is right here. No terminal required.'}
          </p>
        </div>

        {view !== 'help' && (
          <section
            className={`desktop-protection ${status?.enabled ? 'on' : ''}`}
            aria-label="Protection status"
          >
            <div className="desktop-status-icon">
              {busy ? (
                <LoaderCircle className="spin" size={30} />
              ) : (
                <ShieldCheck size={30} />
              )}
            </div>
            <div className="desktop-status-text">
              <span className="desktop-eyebrow">
                {busy
                  ? 'WAITING FOR YOUR COMPUTER'
                  : status?.enabled
                    ? 'RULES INSTALLED'
                    : 'READY WHEN YOU ARE'}
              </span>
              <h2>
                {busy
                  ? 'Updating protection…'
                  : !status
                    ? 'Checking protection…'
                    : status.error
                      ? 'Status needs attention'
                      : status.enabled
                        ? 'Protection is on'
                        : 'Protection is off'}
              </h2>
              <p>
                {status?.enabled
                  ? `${status.domains.length} exact hostname rules installed${pending ? ' · You have unapplied changes' : ''}.`
                  : 'Choose a policy below, then turn protection on.'}
              </p>
            </div>
            <div className="desktop-status-actions">
              <button
                className="desktop-primary"
                type="button"
                disabled={
                  !bridge || !status || busy || selectedDomains.length === 0
                }
                onClick={() => void action('apply')}
              >
                <CirclePower size={16} />
                {pending
                  ? 'Apply changes'
                  : status?.enabled
                    ? 'Reapply protection'
                    : 'Turn protection on'}
              </button>
              {status?.enabled && (
                <button
                  type="button"
                  className="desktop-text-button"
                  disabled={busy}
                  onClick={() => void action('disable')}
                >
                  Turn off protection
                </button>
              )}
            </div>
            <p className="desktop-permission">
              <Info size={14} />
              Your computer asks for administrator permission before changing
              protection. Rules remain on when you close Aegis.
            </p>
          </section>
        )}

        {view === 'protection' && (
          <>
            <div className="desktop-section-title">
              <div>
                <p className="desktop-eyebrow">01 / CHOOSE YOUR BOUNDARY</p>
                <h2>A policy for the way you work.</h2>
              </div>
              <span>{selectedDomains.length} hostnames selected</span>
            </div>
            <div
              className="desktop-policies"
              role="group"
              aria-label="Protection policy"
            >
              {policies.map((policy) => (
                <button
                  key={policy.id}
                  type="button"
                  className={
                    settings.activePolicyId === policy.id ? 'selected' : ''
                  }
                  aria-pressed={settings.activePolicyId === policy.id}
                  disabled={busy}
                  onClick={() => choosePolicy(policy.id)}
                >
                  <span className="desktop-policy-top">
                    <strong>{policy.name}</strong>
                    <span className="desktop-policy-check">
                      {settings.activePolicyId === policy.id && (
                        <Check size={13} />
                      )}
                    </span>
                  </span>
                  <span>{policy.tagline}</span>
                </button>
              ))}
            </div>
            <div className="desktop-scope">
              <Shield size={19} />
              <p>
                <strong>Know your coverage.</strong> Desktop protection blocks
                listed hostnames, including their www aliases. The browser
                extension also covers subdomains. VPNs, proxies, or apps that
                use their own resolver may bypass system rules.
              </p>
            </div>
            <section className="desktop-checker">
              <div>
                <p className="desktop-eyebrow">
                  02 / CHECK YOUR INSTALLED RULES
                </p>
                <h2>Is a site in your protection?</h2>
              </div>
              <label htmlFor="desktop-domain" className="sr-only">
                Website to check
              </label>
              <div className="desktop-search">
                <Search size={17} />
                <input
                  id="desktop-domain"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="chatgpt.com"
                />
              </div>
              <p role="status">
                {!status
                  ? 'Waiting for protection status.'
                  : !test.valid
                    ? 'Enter a valid website address.'
                    : test.blocked
                      ? `${test.domain} has an installed block rule.`
                      : `${test.domain} has no installed block rule.`}
              </p>
              <small>
                This checks the installed rules, not a live connection. Restart
                your browser after changing protection if a site is still open.
              </small>
            </section>
          </>
        )}

        {view === 'exceptions' && (
          <div className="desktop-exceptions">
            {(['allow', 'block'] as const).map((kind) => (
              <section className="desktop-exception-card" key={kind}>
                <h2>{kind === 'allow' ? 'Always allow' : 'Also block'}</h2>
                <p>
                  {kind === 'allow'
                    ? 'Keep a site and its listed subdomains out of your block rules.'
                    : 'Add a specific hostname beyond the Aegis catalog.'}
                </p>
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    addException(
                      kind,
                      kind === 'allow' ? allowDraft : blockDraft,
                    )
                  }}
                >
                  <label className="sr-only" htmlFor={`desktop-${kind}`}>
                    {kind === 'allow' ? 'Domain to allow' : 'Domain to block'}
                  </label>
                  <input
                    id={`desktop-${kind}`}
                    value={kind === 'allow' ? allowDraft : blockDraft}
                    onChange={(event) =>
                      kind === 'allow'
                        ? setAllowDraft(event.target.value)
                        : setBlockDraft(event.target.value)
                    }
                    placeholder={
                      kind === 'allow' ? 'github.com' : 'example.com'
                    }
                    maxLength={2048}
                    disabled={busy}
                  />
                  <button
                    type="submit"
                    className="desktop-add"
                    aria-label={`Add ${kind} exception`}
                    disabled={busy}
                  >
                    <Plus size={18} />
                  </button>
                </form>
                <ul>
                  {settings[
                    kind === 'allow' ? 'allowDomains' : 'blockDomains'
                  ].map((domain) => (
                    <li key={domain}>
                      <span>{domain}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${domain}`}
                        disabled={busy}
                        onClick={() =>
                          setSettings((current) => ({
                            ...current,
                            [kind === 'allow'
                              ? 'allowDomains'
                              : 'blockDomains']: current[
                              kind === 'allow' ? 'allowDomains' : 'blockDomains'
                            ].filter((entry) => entry !== domain),
                          }))
                        }
                      >
                        <X size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
                {settings[kind === 'allow' ? 'allowDomains' : 'blockDomains']
                  .length === 0 && (
                  <span className="desktop-empty">No exceptions yet.</span>
                )}
              </section>
            ))}
          </div>
        )}

        {view === 'help' && (
          <>
            <section className="desktop-help-steps">
              {[
                {
                  title: 'Choose a policy',
                  copy: 'Start with Focus to keep coding tools available, or choose Strict no-AI for every listed service.',
                  Icon: SlidersHorizontal,
                },
                {
                  title: 'Turn protection on',
                  copy: 'Click the protection button and approve the standard Mac or Windows permission prompt. Aegis applies the rules for you.',
                  Icon: CirclePower,
                },
                {
                  title: 'Get back to your day',
                  copy: 'Rules stay installed when Aegis closes. Reopen the app whenever you want to change a policy or turn protection off.',
                  Icon: Clock3,
                },
              ].map(({ title, copy, Icon }, index) => (
                <article key={title}>
                  <span>0{index + 1}</span>
                  <Icon size={22} />
                  <h2>{title}</h2>
                  <p>{copy}</p>
                </article>
              ))}
            </section>
            <div className="desktop-help-note">
              <h2>Before you uninstall</h2>
              <p>
                Open Aegis and choose <strong>Turn off protection</strong>{' '}
                first. Removing the app does not remove installed system rules.
              </p>
              {status?.enabled && (
                <button
                  className="desktop-secondary"
                  disabled={busy}
                  type="button"
                  onClick={() => void action('disable')}
                >
                  Turn off protection
                </button>
              )}
            </div>
            <div className="desktop-help-note">
              <h2>A site still opens?</h2>
              <p>
                Close and reopen your browser. Existing connections, a VPN, or a
                custom DNS resolver can bypass these rules. The desktop app
                blocks exact listed hostnames; use the browser extension for
                subdomain coverage. It cannot detect every new or embedded AI
                feature.
              </p>
            </div>
            <button
              className="desktop-secondary"
              type="button"
              onClick={() => setView('protection')}
            >
              Choose your policy
              <ArrowRight size={16} />
            </button>
          </>
        )}
        <footer className="desktop-footer">
          <span>
            {selectedPolicy?.name ?? 'Custom policy'} · Pack updated{' '}
            {rulePack.updatedAt}
          </span>
          <button
            className="desktop-text-button"
            type="button"
            disabled={!bridge || busy}
            onClick={() => void action('check')}
          >
            <RefreshCw size={13} />
            Check status
          </button>
        </footer>
      </main>
    </div>
  )
}
