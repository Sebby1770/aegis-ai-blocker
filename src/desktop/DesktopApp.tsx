import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CirclePower,
  Crosshair,
  GraduationCap,
  Info,
  ListFilter,
  LoaderCircle,
  LockKeyhole,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  ShieldMinus,
  SlidersHorizontal,
  UsersRound,
  X,
} from 'lucide-react'
import { rulePack, toValidDomain } from '../lib/blocklists'
import { policies, matchPolicyId, settingsForPolicy } from '../lib/policies'
import {
  defaultSettings,
  loadSettings,
  serializeSettings,
  type RulesSettings,
} from '../lib/rules-storage'
import {
  checkDesktopDomain,
  compareDesktopRules,
  desktopDomains,
} from './desktop-rules'
import { RuleReview } from './RuleReview'
import type { DesktopStatus } from './types'

const storageKey = 'aegis.desktop.preferences.v1'
const views = [
  { id: 'protection', label: 'Protection', Icon: Shield },
  { id: 'exceptions', label: 'Exceptions', Icon: ListFilter },
  { id: 'help', label: 'Setup & help', Icon: CircleHelp },
] as const
type View = (typeof views)[number]['id']
type Operation = 'apply' | 'disable' | 'check'
const icons: Record<string, typeof Shield> = {
  'strict-no-ai': LockKeyhole,
  focus: Crosshair,
  'child-safe': UsersRound,
  'school-exam': GraduationCap,
  workplace: BriefcaseBusiness,
  'creative-allowed': Palette,
  'research-no-chat': BookOpen,
}
const options = [
  {
    id: 'standard',
    name: 'Standard',
    tagline: 'Block all categories, excluding strict-only services',
  },
  ...policies,
]

function isStandard(settings: RulesSettings) {
  return (
    !settings.strictMode &&
    rulePack.categories.every(({ id }) => settings.enabledCategories[id])
  )
}

function readPreferences() {
  const saved = loadSettings(() => localStorage.getItem(storageKey))
  return { ...saved, activePolicyId: matchPolicyId(saved) }
}

export function DesktopApp() {
  const [view, setView] = useState<View>('protection')
  const [settings, setSettings] = useState(readPreferences)
  const [status, setStatus] = useState<DesktopStatus | null>(null)
  const bridge = window.aegisDesktop
  const [operation, setOperation] = useState<Operation | null>(
    bridge ? 'check' : null,
  )
  const [review, setReview] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [query, setQuery] = useState('chatgpt.com')
  const [drafts, setDrafts] = useState({ allow: '', block: '' })
  const selectedDomains = useMemo(() => desktopDomains(settings), [settings])
  const known = status && !status.unavailable ? status : null
  const changes = useMemo(
    () => (known ? compareDesktopRules(known.domains, selectedDomains) : null),
    [known, selectedDomains],
  )
  const busy = operation !== null
  const pending = Boolean(
    changes && (changes.added.length || changes.removed.length),
  )
  const selectedId = isStandard(settings) ? 'standard' : settings.activePolicyId
  const selectedPolicy = options.find(({ id }) => id === selectedId)
  const exceptionCount =
    settings.allowDomains.length + settings.blockDomains.length
  const test = checkDesktopDomain(query, known?.domains ?? [])
  const applyLabel = known?.enabled ? 'Apply changes' : 'Turn protection on'
  const canApply = Boolean(known && pending && !busy && selectedDomains.length)
  const platform =
    status?.platform === 'win32'
      ? 'This Windows PC'
      : status?.platform === 'darwin'
        ? 'This Mac'
        : 'This computer'
  const statusTitle =
    operation === 'check'
      ? 'Checking protection…'
      : busy
        ? 'Updating protection…'
        : !known
          ? 'Status unavailable'
          : known.enabled
            ? 'Protection is on'
            : 'Protection is off'
  const Icon = busy
    ? LoaderCircle
    : !known
      ? Info
      : known.enabled
        ? ShieldCheck
        : ShieldMinus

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
        if (current) setStatus(next)
      })
      .catch(() => {
        if (current)
          setError('Could not read protection status. Check again to retry.')
      })
      .finally(() => {
        if (current) setOperation(null)
      })
    return () => {
      current = false
    }
  }, [bridge])

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 3500)
    return () => clearTimeout(timer)
  }, [message])

  async function action(kind: Operation) {
    if (!bridge || busy) return
    setOperation(kind)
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
      if (!next.error) {
        setMessage(
          kind === 'apply'
            ? 'Rules applied. Reopen any sites already in use.'
            : kind === 'disable'
              ? 'Aegis rules removed.'
              : 'Protection status checked.',
        )
      }
    } catch {
      setStatus(null)
      setError('Could not confirm protection. Check status to try again.')
    } finally {
      setOperation(null)
    }
  }

  function choosePolicy(id: string) {
    const policy = policies.find((entry) => entry.id === id)
    setSettings((current) => ({
      ...(policy
        ? settingsForPolicy(policy, current.exportFormat)
        : defaultSettings()),
      exportFormat: current.exportFormat,
      allowDomains: current.allowDomains,
      blockDomains: current.blockDomains,
    }))
    setMessage('')
    setError('')
  }

  function addException(kind: 'allow' | 'block') {
    const domain = toValidDomain(drafts[kind])
    if (!domain) {
      setError('Enter a valid website address, like example.com.')
      return
    }
    if (
      settings[kind === 'allow' ? 'allowDomains' : 'blockDomains'].includes(
        domain,
      )
    ) {
      setError('That exception is already in your list.')
      return
    }
    if (exceptionCount >= 500) {
      setError(
        'You can save up to 500 exceptions. Remove one before adding another.',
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
        'An allow exception covers this domain. Remove it before blocking the site.',
      )
      return
    }
    setSettings((current) =>
      kind === 'allow'
        ? {
            ...current,
            allowDomains: [...current.allowDomains, domain],
            blockDomains: current.blockDomains.filter(
              (entry) => entry !== domain && !entry.endsWith(`.${domain}`),
            ),
          }
        : { ...current, blockDomains: [...current.blockDomains, domain] },
    )
    setDrafts({ ...drafts, [kind]: '' })
    setError('')
    setMessage('Exception saved to your selected policy.')
  }

  function navigate(next: View) {
    setView(next)
    setError('')
    setMessage('')
    window.scrollTo(0, 0)
  }

  const warning = !bridge
    ? 'Open the desktop app to manage this computer’s protection.'
    : error || status?.error
  const reviewButton = (
    <button
      className="review-button"
      disabled={!changes || busy}
      onClick={() => setReview(true)}
    >
      {pending ? 'Review changes' : 'View hostnames'} <ArrowRight size={15} />
    </button>
  )

  return (
    <div className="desktop-shell">
      <aside>
        <div className="brand">
          <ShieldCheck size={30} />
          <span>
            aegis<span>.</span>
          </span>
        </div>
        <nav aria-label="App navigation">
          {views.map(({ id, label, Icon }) => (
            <button
              key={id}
              aria-current={view === id ? 'page' : undefined}
              onClick={() => navigate(id)}
            >
              <Icon size={18} />
              {label}
              {id === 'exceptions' && exceptionCount > 0 && (
                <span className="counter" aria-hidden="true">
                  {exceptionCount}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="device">
          <Monitor size={19} />
          <div>
            <strong>{platform}</strong>
            <p>Settings stored locally</p>
          </div>
        </div>
        <small>
          Aegis {status?.version ?? 'Desktop'}
          <br />
          Rule pack {rulePack.version}
        </small>
      </aside>

      <main>
        <header className="topline">
          <h1>{views.find(({ id }) => id === view)?.label}</h1>
          {status?.demo && (
            <span className="demo">
              <Info size={14} />
              Preview mode · no system changes
            </span>
          )}
          <button
            className="refresh"
            disabled={!bridge || busy}
            onClick={() => void action('check')}
          >
            <RefreshCw
              size={14}
              className={operation === 'check' ? 'spin' : ''}
            />
            Check status
          </button>
        </header>
        {warning && (
          <p className="warning" role="alert">
            <Info size={17} />
            {warning}
          </p>
        )}
        {view !== 'help' && (
          <section
            aria-label="Protection status"
            className={`protection ${known?.enabled ? 'on' : ''}`}
          >
            <div className="status-content">
              <span className="status-icon">
                <Icon size={32} className={busy ? 'spin' : ''} />
              </span>
              <div aria-live="polite">
                <h2>{statusTitle}</h2>
                <p>
                  {busy
                    ? operation === 'check'
                      ? 'Reading installed rules.'
                      : 'Waiting for administrator approval.'
                    : !known
                      ? 'Check status before changing rules.'
                      : known.enabled
                        ? `${known.domains.length} hostname rules installed${pending ? ' · Changes pending' : ''}`
                        : 'Choose a policy and turn it on when ready.'}
                </p>
              </div>
            </div>
            <div className="actions">
              {known &&
                (!known.enabled || (pending && selectedDomains.length > 0)) && (
                  <button
                    className="primary"
                    disabled={!canApply}
                    onClick={() => void action('apply')}
                  >
                    <CirclePower size={17} />
                    {applyLabel}
                  </button>
                )}
              {known?.enabled && (
                <button
                  className={
                    pending && selectedDomains.length ? 'subtle' : 'primary'
                  }
                  disabled={busy}
                  onClick={() => void action('disable')}
                >
                  {(!pending || !selectedDomains.length) && (
                    <CirclePower size={17} />
                  )}
                  Turn off protection
                </button>
              )}
            </div>
            <p className="permission">
              <LockKeyhole size={13} />
              Changes need administrator approval. Protection stays on when you
              close Aegis.
            </p>
          </section>
        )}

        <div className="view" key={view}>
          {view === 'protection' && (
            <div className="workspace">
              <section className="panel policies">
                <h2>Choose a policy</h2>
                <div role="group" aria-label="Protection policy">
                  {options.map((policy) => {
                    const PolicyIcon = icons[policy.id] ?? SlidersHorizontal
                    const selected = selectedId === policy.id
                    return (
                      <button
                        key={policy.id}
                        aria-pressed={selected}
                        disabled={busy}
                        onClick={() => choosePolicy(policy.id)}
                        title={policy.tagline}
                      >
                        <PolicyIcon size={17} />
                        <span>{policy.name}</span>
                        <span className="radio">
                          {selected && <Check size={12} strokeWidth={3} />}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </section>

              <div className="tools">
                <section className="panel preview">
                  <h2>Policy preview</h2>
                  <strong key={selectedDomains.length}>
                    {selectedDomains.length}
                    <span>hostnames selected</span>
                  </strong>
                  <p>
                    {selectedPolicy?.tagline ?? 'Your saved category settings'}
                  </p>
                  {changes && (
                    <div className="diff">
                      {pending ? (
                        <>
                          <span>{changes.added.length} to add</span>
                          <span>{changes.removed.length} to remove</span>
                        </>
                      ) : (
                        <span>Matches installed rules</span>
                      )}
                    </div>
                  )}
                  {reviewButton}
                </section>
                <section className="panel checker">
                  <h2>Check a website</h2>
                  <label className="search-box">
                    <Search size={16} />
                    <input
                      type="search"
                      aria-label="Website to check"
                      value={query}
                      maxLength={2048}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="example.com"
                    />
                  </label>
                  <div role="status">
                    {!test.valid ? (
                      <p>Enter a valid website address.</p>
                    ) : (
                      <>
                        <div className="check-row">
                          Installed{' '}
                          <strong>
                            {busy
                              ? 'Checking…'
                              : !known
                                ? 'Unknown'
                                : test.blocked
                                  ? 'Blocked'
                                  : 'No block'}
                          </strong>
                        </div>
                        <div className="check-row">
                          Selected policy{' '}
                          <strong>
                            {selectedDomains.includes(test.domain)
                              ? 'Blocked'
                              : 'No block'}
                          </strong>
                        </div>
                      </>
                    )}
                  </div>
                  <small>Checks exact hostname rules locally.</small>
                </section>
              </div>
            </div>
          )}

          {view === 'exceptions' && (
            <>
              <div className="exception-summary">
                <div>
                  <h2>{selectedPolicy?.name ?? 'Custom'}</h2>
                  <p>Exceptions follow you across policies.</p>
                </div>
                {reviewButton}
              </div>
              <div className="exceptions">
                {(['allow', 'block'] as const).map((kind) => {
                  const field =
                    kind === 'allow' ? 'allowDomains' : 'blockDomains'
                  return (
                    <section className="panel" key={kind}>
                      <h2>
                        {kind === 'allow' ? 'Always allow' : 'Also block'}
                      </h2>
                      <p>
                        {kind === 'allow'
                          ? 'Exclude a site and its listed subdomains from blocking.'
                          : 'Block an exact hostname and its www alias.'}
                      </p>
                      <form
                        onSubmit={(event) => {
                          event.preventDefault()
                          addException(kind)
                        }}
                      >
                        <input
                          aria-label={`Domain to ${kind}`}
                          value={drafts[kind]}
                          onChange={(event) =>
                            setDrafts({ ...drafts, [kind]: event.target.value })
                          }
                          placeholder={
                            kind === 'allow' ? 'github.com' : 'example.com'
                          }
                          maxLength={2048}
                          disabled={busy}
                        />
                        <button
                          className="primary"
                          aria-label={`Add ${kind} exception`}
                          disabled={busy}
                        >
                          <Plus size={17} />
                        </button>
                      </form>
                      {settings[field].length ? (
                        <ul>
                          {settings[field].map((domain) => (
                            <li key={domain}>
                              <span>{domain}</span>
                              <button
                                className="icon-button"
                                aria-label={`Remove ${domain}`}
                                disabled={busy}
                                onClick={() => {
                                  setSettings((current) => ({
                                    ...current,
                                    [field]: current[field].filter(
                                      (entry) => entry !== domain,
                                    ),
                                  }))
                                  setError('')
                                  setMessage(
                                    'Exception removed from your selected policy.',
                                  )
                                }}
                              >
                                <X size={15} />
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <small>No exceptions yet.</small>
                      )}
                    </section>
                  )
                })}
              </div>
            </>
          )}

          {view === 'help' && (
            <section className="panel help">
              <h2>Getting started</h2>
              <p>
                Choose a policy, then review the hostnames it will block. Add
                personal exceptions for the sites you need. Turn protection on
                and approve the permission prompt.
              </p>
              <button
                className="review-button"
                onClick={() => navigate('protection')}
              >
                Choose your policy <ChevronRight size={16} />
              </button>
              <h2>What does Aegis cover?</h2>
              <p>
                Desktop protection covers exact hostnames, including listed www
                aliases. The browser extension can also cover subdomains. The
                website checker reads installed rules locally without connecting
                to the site. Aegis does not collect your browsing history.
              </p>
              <h2>A site still opens?</h2>
              <p>
                Close and reopen your browser. Existing connections, a VPN, a
                proxy or an app with its own DNS resolver can bypass system
                rules.
              </p>
              <h2>Before you uninstall</h2>
              <p>
                Turn off protection first. Removing the app leaves installed
                rules on your computer.
              </p>
              {known?.enabled && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => void action('disable')}
                >
                  Turn off protection
                </button>
              )}
              <small>Rule pack updated {rulePack.updatedAt}</small>
            </section>
          )}
        </div>
      </main>
      {review && changes && (
        <RuleReview
          changes={changes}
          applyLabel={applyLabel}
          onApply={canApply ? () => void action('apply') : undefined}
          onClose={() => setReview(false)}
        />
      )}
      {message && (
        <div className="toast" role="status">
          <CircleCheck size={16} />
          {message}
        </div>
      )}
    </div>
  )
}
