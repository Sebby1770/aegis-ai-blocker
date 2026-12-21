import { useEffect, useMemo, useState, type SetStateAction } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  BookMarked,
  FileDown,
  Redo2,
  Route,
  Undo2,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CirclePower,
  Crosshair,
  ClipboardCheck,
  History,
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
  ScanSearch,
  Shield,
  ShieldCheck,
  ShieldMinus,
  SlidersHorizontal,
  UsersRound,
  X,
} from 'lucide-react'
import { rulePack, toValidDomain } from '../lib/blocklists'
import { matchPolicyId } from '../lib/policies'
import {
  createRulesHistory,
  editRules,
  undoRules,
  redoRules,
} from '../lib/rules-history'
import { GuidedSetup } from './GuidedSetup'
import {
  chooseDesktopPreset,
  desktopPolicies as options,
  maxDesktopExceptions,
} from './setup'

import {
  loadSettings,
  serializeSettings,
  type RulesSettings,
} from '../lib/rules-storage'
import {
  checkDesktopDomain,
  compareDesktopRules,
  desktopPolicyId,
} from './desktop-rules'
import { compileImpact } from '../lib/impact'
import { MAX_DESKTOP_ENTRIES } from './import-policy'
import { Checks } from './Checks'
import { Library } from './Library'
import { Customize } from './Customize'
import { desktopReceipt } from './receipt'
import { downloadText } from '../lib/download'
import {
  readReceipt,
  confirmedReceipt,
  recoveryKey,
  canRestore,
} from './recovery'
import { compareSites, inspectInstallation } from './desktop-health'
import { SiteInspector } from './SiteInspector'
import { Diagnostics } from './Diagnostics'
import { useReadback } from './useReadback'
import { RuleReview } from './RuleReview'

const storageKey = 'aegis.desktop.preferences.v1'
const views = [
  { id: 'protection', label: 'Protection', Icon: Shield },
  { id: 'guided', label: 'Guided setup', Icon: Route },
  { id: 'inspect', label: 'Site inspector', Icon: ScanSearch },
  { id: 'checks', label: 'Policy checks', Icon: ClipboardCheck },
  { id: 'exceptions', label: 'Exceptions', Icon: ListFilter },
  { id: 'library', label: 'Library', Icon: BookMarked },
  { id: 'diagnostics', label: 'Diagnostics', Icon: Activity },
  { id: 'recovery', label: 'Recovery', Icon: History },
  { id: 'help', label: 'Setup & help', Icon: CircleHelp },
] as const
type View = (typeof views)[number]['id']
type Review = 'apply' | 'undo' | 'repair'
type Operation = Review | 'disable' | 'check' | 'receipt'
const icons: Record<string, typeof Shield> = {
  'strict-no-ai': LockKeyhole,
  focus: Crosshair,
  'child-safe': UsersRound,
  'school-exam': GraduationCap,
  workplace: BriefcaseBusiness,
  'creative-allowed': Palette,
  'research-no-chat': BookOpen,
}
function readPreferences() {
  const saved = loadSettings(() => localStorage.getItem(storageKey))
  return { ...saved, activePolicyId: matchPolicyId(saved) }
}

export function DesktopApp() {
  const [view, setView] = useState<View>('protection')
  const [history, setHistory] = useState(() =>
    createRulesHistory(readPreferences()),
  )
  const settings = history.present
  const [customizing, setCustomizing] = useState(false)
  const [startWithSites, setStartWithSites] = useState(false)
  function setSettings(next: SetStateAction<RulesSettings>) {
    setHistory((current) => editRules(current, next))
    setError('')
    setMessage('')
  }
  const bridge = window.aegisDesktop
  const [operation, setOperation] = useState<Operation | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [initialSites, setInitialSites] = useState<string[]>([])
  const [names, setNames] = useState<string[]>([])
  const [receipt, setReceipt] = useState(() =>
    readReceipt(() => localStorage.getItem(recoveryKey)),
  )
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const { status, at, invalidate, record } = useReadback(
    bridge,
    !!operation,
    () => {
      if (!review) return
      setReview(null)
      setError(
        'Installed status changed during review. Check the current entries before continuing.',
      )
    },
  )
  const [query, setQuery] = useState('chatgpt.com')
  const [drafts, setDrafts] = useState({ allow: '', block: '' })
  const impact = useMemo(() => compileImpact(settings), [settings])
  const selectedDomains = useMemo(() => [...impact.desktop], [impact])
  const checks = useMemo(() => impact.check('desktop'), [impact])
  const conflicts = checks.filter(({ verdict }) => verdict !== 'pass').length
  const known = status && !status.unavailable ? status : null
  const installation = useMemo(
    () => inspectInstallation(known, receipt),
    [known, receipt],
  )
  const { repair } = installation
  const comparison = useMemo(
    () =>
      compareSites(
        checks,
        names,
        known?.domains ?? null,
        impact.desktop,
        receipt?.installed,
      ),
    [checks, names, known, receipt, impact.desktop],
  )
  const canRepair = !!repair && comparison.repairConflicts === 0
  const changes = useMemo(
    () => (known ? compareDesktopRules(known.domains, selectedDomains) : null),
    [known, selectedDomains],
  )
  const undoChanges =
    receipt && known && canRestore(receipt, known)
      ? compareDesktopRules(known.domains, receipt.previous)
      : null
  const reviewed =
    review === 'undo' ? undoChanges : review === 'repair' ? repair : changes
  const reading =
    (!!bridge && !at) || operation === 'check' || operation === 'receipt'
  const busy = operation !== null || reading
  const pending = Boolean(
    changes && (changes.added.length || changes.removed.length),
  )
  const selectedId = desktopPolicyId(settings)
  const selectedPolicy = options.find(({ id }) => id === selectedId)
  const exceptionCount =
    settings.allowDomains.length + settings.blockDomains.length
  const test = checkDesktopDomain(query, known?.domains ?? [])
  const applyLabel = known?.enabled ? 'Apply changes' : 'Turn protection on'
  const canApply = Boolean(
    known?.revision &&
    pending &&
    !busy &&
    !conflicts &&
    selectedDomains.length &&
    selectedDomains.length <= MAX_DESKTOP_ENTRIES,
  )
  const platform =
    status?.platform === 'win32'
      ? 'This Windows PC'
      : status?.platform === 'darwin'
        ? 'This Mac'
        : 'This computer'
  const statusTitle = reading
    ? 'Checking protection…'
    : busy
      ? 'Updating protection…'
      : !known
        ? 'Status unavailable'
        : repair
          ? 'Installed rules changed'
          : known.enabled
            ? 'Protection is on'
            : 'Protection is off'
  const Icon = busy
    ? LoaderCircle
    : repair
      ? AlertTriangle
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
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 3500)
    return () => clearTimeout(timer)
  }, [message])

  async function action(kind: Operation) {
    if (!bridge || busy) return
    invalidate()
    setOperation(kind)
    setError('')
    setMessage('')
    try {
      if (kind === 'check' || kind === 'receipt') {
        const next = await bridge.getStatus()
        record(next)
        if (kind === 'receipt') {
          try {
            const proof = await desktopReceipt(next)
            downloadText(
              'aegis-desktop-receipt.json',
              JSON.stringify(proof, null, 2),
            )
          } catch {
            setError(
              'A receipt could not be saved. Check protection status and try again.',
            )
          }
        } else if (!next.error) setMessage('Protection status checked.')
        return
      }
      if (!known?.revision || (kind === 'apply' && !canApply)) return
      if (kind === 'undo' && !undoChanges) return
      if (kind === 'repair' && (!canRepair || !receipt?.installed)) return
      const expected =
        kind === 'apply'
          ? selectedDomains
          : kind === 'repair'
            ? receipt!.installed!
            : kind === 'undo'
              ? receipt!.previous
              : []
      const next = expected.length
        ? await bridge.apply(expected, known.revision)
        : await bridge.disable(known.revision)
      record(next)
      if (next.error) return
      const saved = confirmedReceipt(known, expected, next)
      if (!saved) {
        setError(
          'Could not confirm this change. Check the installed rules before continuing.',
        )
        return
      }
      setReceipt(saved)
      try {
        localStorage.setItem(recoveryKey, JSON.stringify(saved))
      } catch {
        setError(
          'Change confirmed. Undo is available only until you close this window.',
        )
      }
      setMessage(
        kind === 'repair'
          ? 'Last confirmed list restored and checked. Draft unchanged.'
          : kind === 'undo'
            ? 'Previous rules restored and checked.'
            : kind === 'disable'
              ? 'Aegis rules removed and checked.'
              : 'Rules applied and checked. Reopen any sites already in use.',
      )
    } catch {
      record(null)
      setError('Could not confirm protection. Check status to try again.')
    } finally {
      setOperation(null)
    }
  }

  function choosePolicy(id: string) {
    setSettings((current) => chooseDesktopPreset(current, id))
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
    if (exceptionCount >= maxDesktopExceptions) {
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
    setMessage('Exception added to your draft.')
  }

  function navigate(next: View, sites = false, inspect: string[] = []) {
    setInitialSites(inspect)
    if (next !== 'protection') setQuery(test.domain)
    if (next !== 'diagnostics') setNames([])
    setStartWithSites(sites)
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
      onClick={() => setReview('apply')}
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
              aria-description={
                id === 'diagnostics' &&
                (repair || comparison.installedConflicts)
                  ? 'Review installed entries'
                  : undefined
              }
              onClick={() => navigate(id)}
            >
              <Icon size={18} />
              {label}
              {id === 'diagnostics' &&
                (repair || !!comparison.installedConflicts) && (
                  <AlertTriangle
                    size={14}
                    className="counter"
                    aria-hidden="true"
                  />
                )}
              {id === 'checks' && conflicts > 0 && (
                <span className="counter" aria-hidden="true">
                  {conflicts}
                </span>
              )}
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
          {view !== 'guided' &&
            (!!history.past.length || !!history.future.length) && (
              <div
                className="draft-steps"
                role="group"
                aria-label="Draft history"
              >
                {(['undo', 'redo'] as const).map((kind) => {
                  const undo = kind === 'undo'
                  const count = undo
                    ? history.past.length
                    : history.future.length
                  const HistoryIcon = undo ? Undo2 : Redo2
                  const label = (undo ? 'Undo' : 'Redo') + ' draft edit'
                  return (
                    <button
                      key={kind}
                      className="refresh undo-draft"
                      disabled={busy || !count}
                      title={
                        label +
                        ' · ' +
                        count +
                        ' available. Installed rules stay unchanged.'
                      }
                      aria-label={label}
                      onClick={() => {
                        setHistory(undo ? undoRules : redoRules)
                        setError('')
                        setMessage(
                          undo
                            ? 'Last draft edit undone. Installed rules are unchanged.'
                            : 'Draft edit restored. Installed rules are unchanged.',
                        )
                      }}
                    >
                      <HistoryIcon size={14} />
                      {undo ? 'Undo' : 'Redo'}
                    </button>
                  )
                })}
              </div>
            )}
          <button
            className="refresh"
            disabled={!bridge || busy}
            onClick={() => void action('check')}
          >
            <RefreshCw size={14} className={reading ? 'spin' : ''} />
            Check status
          </button>
        </header>
        {selectedDomains.length > MAX_DESKTOP_ENTRIES && view !== 'guided' && (
          <p className="warning" role="alert">
            Reduce this policy to 2,000 desktop hostnames including www aliases
            before applying.
          </p>
        )}
        {warning && (
          <p className="warning" role="alert">
            <Info size={17} />
            {warning}
          </p>
        )}
        {conflicts > 0 &&
          view !== 'checks' &&
          view !== 'help' &&
          view !== 'guided' && (
            <p className="warning" role="status">
              <Info size={16} />
              The selected policy conflicts with {conflicts}{' '}
              {conflicts === 1 ? 'check' : 'checks'}.
              <button onClick={() => navigate('checks')}>
                Review conflicts <ArrowRight size={15} />
              </button>
            </p>
          )}
        {view !== 'help' && view !== 'guided' && view !== 'inspect' && (
          <section
            aria-label="Protection status"
            className={`protection ${repair ? 'unexpected' : known?.enabled ? 'on' : ''}`}
          >
            <div className="status-content">
              <span className="status-icon">
                <Icon size={32} className={busy ? 'spin' : ''} />
              </span>
              <div aria-live="polite">
                <h2>{statusTitle}</h2>
                <p>
                  {busy
                    ? reading
                      ? 'Reading installed rules.'
                      : 'Waiting for administrator approval.'
                    : !known
                      ? 'Check status before changing rules.'
                      : repair
                        ? view === 'diagnostics'
                          ? 'Undo paused to protect newer changes.'
                          : `${repair.added.length} missing · ${repair.removed.length} unexpected · ${known.domains.length} installed`
                        : known.enabled
                          ? `${known.domains.length} hostname rules installed${pending ? ' · Draft differs' : ''}`
                          : 'The draft has no effect until you turn protection on.'}
                </p>
              </div>
            </div>
            <div className="actions">
              {known &&
                (!known.enabled || (pending && selectedDomains.length > 0)) && (
                  <button
                    className="primary"
                    disabled={!canApply}
                    onClick={() => setReview('apply')}
                  >
                    <CirclePower size={17} />
                    {applyLabel}
                  </button>
                )}
              {known && !known.enabled && (
                <button
                  className="subtle"
                  disabled={busy}
                  onClick={() => navigate('guided')}
                >
                  Set up step by step <ChevronRight size={13} />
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
            <div className="permission">
              <LockKeyhole size={13} />
              <span>Changes need administrator approval.</span>
              {known && at && (
                <span className="last-read">
                  Checked {at.toLocaleTimeString()}
                </span>
              )}
              {view !== 'diagnostics' && (
                <button
                  className="inspect-link"
                  onClick={() => navigate('diagnostics')}
                >
                  {repair ? 'Inspect changes' : 'View diagnostics'}{' '}
                  <ChevronRight size={13} />
                </button>
              )}
            </div>
          </section>
        )}

        <div className="view" key={view}>
          {view === 'guided' && (
            <GuidedSetup
              settings={settings}
              installed={known}
              disabled={busy}
              startWithSites={startWithSites}
              cancel={() => navigate('protection')}
              manageChecks={() => navigate('checks')}
              save={(next, reviewInstallation) => {
                setSettings(next)
                navigate('protection')
                if (reviewInstallation) setReview('apply')
                else setMessage('Draft ready. Installed rules are unchanged.')
              }}
            />
          )}
          {view === 'inspect' && (
            <SiteInspector
              initial={initialSites}
              settings={settings}
              impact={impact}
              known={known}
              disabled={busy}
              repair={!!repair}
              pending={pending}
              save={setSettings}
              fix={() => setReview('repair')}
              review={() => setReview('apply')}
              exceptions={() => navigate('exceptions')}
              refresh={() => void action('check')}
            />
          )}
          {view === 'diagnostics' && (
            <Diagnostics
              onInspect={() =>
                navigate('inspect', false, [
                  ...new Set(comparison.rows.map((row) => row.host)),
                ])
              }
              installation={installation}
              comparison={comparison}
              known={known}
              readAt={at}
              disabled={busy}
              names={names}
              setNames={setNames}
              onChecks={() => navigate('checks')}
              onRepair={() => setReview('repair')}
              onDraft={() => setReview('apply')}
              pending={pending}
            />
          )}
          {view === 'protection' && (
            <div className="workspace">
              <section className="panel policies">
                <div className="policy-head">
                  <h2>Choose a policy</h2>
                  <button
                    className="review-button"
                    disabled={busy}
                    onClick={() => setCustomizing(true)}
                  >
                    <SlidersHorizontal size={14} /> Customize
                  </button>
                </div>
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
                  <div className="draft-title">
                    <h2>Current draft</h2>
                    <button
                      className="review-button"
                      onClick={() => navigate('library')}
                    >
                      <BookMarked size={15} /> Save or switch
                    </button>
                  </div>
                  <strong key={selectedDomains.length}>
                    {selectedDomains.length}
                    <span>hostnames selected</span>
                  </strong>
                  <p>
                    {selectedPolicy?.tagline ??
                      'Custom policy · Your own category choices'}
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
                  <button
                    className="review-button"
                    onClick={() => navigate('checks')}
                  >
                    {checks.length
                      ? checks.length + ' policy checks'
                      : 'Add a must-work site'}{' '}
                    <ClipboardCheck size={15} />
                  </button>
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
                          Current draft{' '}
                          <strong>
                            {selectedDomains.includes(test.domain)
                              ? 'Blocked'
                              : 'No block'}
                          </strong>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="si-launch">
                    <small>Exact Aegis entries only</small>
                    <button
                      className="review-button"
                      onClick={() =>
                        navigate(
                          'inspect',
                          false,
                          test.valid ? [test.domain] : [],
                        )
                      }
                    >
                      Inspect sites <ArrowRight size={14} />
                    </button>
                  </div>
                </section>
              </div>
            </div>
          )}

          {view === 'checks' && (
            <Checks
              settings={settings}
              impact={impact}
              disabled={busy}
              update={setSettings}
              onEdit={() => navigate('exceptions')}
              onSetup={() => navigate('guided', true)}
            />
          )}
          {view === 'library' && (
            <Library
              settings={settings}
              count={selectedDomains.length}
              disabled={busy}
              update={setSettings}
              notify={setMessage}
            />
          )}
          {view === 'recovery' && (
            <section className="panel recovery">
              <header>
                <h2>Installed rules receipt</h2>
                <button
                  className="review-button"
                  disabled={busy || !known || known.demo}
                  onClick={() => void action('receipt')}
                >
                  <FileDown size={16} /> Save receipt
                </button>
              </header>
              <p>
                {known?.demo
                  ? 'Receipts require a real installation.'
                  : 'Aegis rechecks the installed rules and saves a JSON file for comparison in the web dashboard.'}
              </p>
              <small>
                Includes the rule fingerprint, time and pack version. No
                hostnames are listed. A fingerprint may identify a known policy.
                It cannot prove network access.
              </small>
              <hr />
              <header>
                <h2>Last confirmed change</h2>
                <History size={18} />
              </header>
              {receipt ? (
                <>
                  <p>
                    {receipt.demo ? 'Simulated' : 'Checked on this computer'} ·{' '}
                    {new Date(receipt.checkedAt).toLocaleString()} ·{' '}
                    {receipt.count} installed hostnames
                  </p>
                  <p>
                    Client rule pack {receipt.pack} · Previous snapshot contains{' '}
                    {receipt.previous.length} hostnames.
                  </p>
                  {!undoChanges && (
                    <p className="warning">
                      Installed state changed or unavailable. Undo is paused to
                      protect newer edits.
                    </p>
                  )}
                  {repair && (
                    <button
                      className="review-button"
                      onClick={() => navigate('diagnostics')}
                    >
                      Inspect installed rules <ArrowRight size={15} />
                    </button>
                  )}
                  <div className="choices">
                    <button
                      className="primary"
                      disabled={busy || !undoChanges}
                      onClick={() => setReview('undo')}
                    >
                      Review previous rules <ArrowRight size={15} />
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        try {
                          localStorage.removeItem(recoveryKey)
                          setReceipt(null)
                        } catch {
                          setError(
                            'Could not clear recovery data on this computer.',
                          )
                        }
                      }}
                    >
                      Forget snapshot
                    </button>
                  </div>
                </>
              ) : (
                <p>
                  After a confirmed change, Aegis keeps one previous list on
                  this computer for undo.
                </p>
              )}
              <small>
                Forget snapshot clears the local comparison list and undo copy.
                Undo restores installed hostnames only. Your current policy
                draft and checks stay unchanged. Readback confirms file
                contents. It cannot verify network access.
              </small>
              <hr />
              <h2>Remove protection</h2>
              <p>
                Remove only the rules managed by Aegis before uninstalling. Your
                other system entries stay in place.
              </p>
              <div className="choices">
                <button
                  className="primary"
                  disabled={busy || !known?.enabled}
                  onClick={() => void action('disable')}
                >
                  Remove protection
                </button>
              </div>
            </section>
          )}

          {view === 'exceptions' && (
            <>
              <div className="exception-summary">
                <div>
                  <h2>{selectedPolicy?.name ?? 'Custom'}</h2>
                  <p>
                    Preset changes keep your exceptions. Saved copies have their
                    own.
                  </p>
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
                                    'Exception removed from your draft.',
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
                onClick={() => navigate('guided')}
              >
                Start guided setup <ChevronRight size={16} />
              </button>
              <h2>How do I switch between setups?</h2>
              <p>
                Save a named draft in Library. Review a saved copy or import a
                policy JSON file to compare it with your draft. Your checks
                carry over. Resolve any conflicts before applying the changes to
                this computer.
              </p>
              <button
                className="review-button"
                onClick={() => navigate('library')}
              >
                Open Library <ChevronRight size={16} />
              </button>
              <h2>What does Aegis cover?</h2>
              <p>
                Desktop protection covers exact hostnames, including listed www
                aliases. The browser extension can also cover subdomains. The
                website checker reads installed rules locally without connecting
                to the site. Aegis does not collect your browsing history.
              </p>
              <h2>Did my installed rules change?</h2>
              <p>
                While Aegis is open and visible, it reads the local entries
                about once a minute and on return to the app. Closing Aegis
                leaves installed rules in place. Open Diagnostics to compare the
                last confirmed list with installed entries, review a repair and
                check websites without visiting them.
              </p>
              <button
                className="review-button"
                onClick={() => navigate('diagnostics')}
              >
                Open Diagnostics <ChevronRight size={16} />
              </button>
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
      {customizing && (
        <Customize
          settings={settings}
          update={(next) => {
            setSettings(next)
            setError('')
            setMessage('Draft updated. Installed rules are unchanged.')
          }}
          close={() => setCustomizing(false)}
        />
      )}
      {review && reviewed && (
        <RuleReview
          changes={reviewed}
          restoring={review === 'undo'}
          repairing={review === 'repair'}
          applyLabel={
            review === 'repair'
              ? receipt?.installed?.length
                ? 'Restore confirmed rules'
                : 'Restore protection off'
              : review === 'undo'
                ? 'Restore previous rules'
                : applyLabel
          }
          onApply={
            review === 'undo'
              ? () => void action('undo')
              : review === 'repair'
                ? canRepair
                  ? () => void action('repair')
                  : undefined
                : canApply
                  ? () => void action('apply')
                  : undefined
          }
          onClose={() => setReview(null)}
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
