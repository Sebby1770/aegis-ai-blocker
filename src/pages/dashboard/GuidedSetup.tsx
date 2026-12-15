import { useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Download,
  Globe2,
  Laptop,
  LockKeyhole,
  MonitorCheck,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import { Link } from '../../components/Link'
import { useRules } from '../../lib/rules-context'
import { policies } from '../../lib/policies'
import { createPolicyBackup } from '../../lib/policy-backup'
import { parseSettings, type RulesSettings } from '../../lib/rules-storage'
import { downloadText } from '../../lib/download'
import { destinations } from '../../lib/impact'
import {
  compareDrafts,
  intentions,
  presetDraft,
  prepareDraft,
  requirements,
  reviewDraft,
  transferProblem,
  type Destination,
} from '../../lib/guided-setup'
import { ReceiptCheck } from './ReceiptCheck'
import './guided-setup.css'

const steps = ['Choose', 'Add checks', 'Review', 'Install']
const devices = [
  { id: 'browser', title: 'Browser', icon: Globe2, copy: 'Chrome, Edge or Brave' },
  { id: 'desktop', title: 'Desktop', icon: Laptop, copy: 'Mac or Windows' },
] as const

function Differences({
  base,
  draft,
  target,
}: {
  base: RulesSettings
  draft: RulesSettings
  target: Destination
}) {
  const diff = useMemo(() => compareDrafts(base, draft, target), [base, draft, target])
  return (
    <details className="guide-diff">
      <summary>
        Changes from your draft · {diff.added.length} blocked, {diff.removed.length} unblocked
      </summary>
      <p>Includes known names and aliases. Browser rules also cover unlisted subdomains.</p>
      {!diff.added.length && !diff.removed.length && <p>No change to blocking for these names.</p>}
      <div>
        {diff.added.map((h) => (
          <div key={h}>+ Block {h}</div>
        ))}
        {diff.removed.map((h) => (
          <div key={h}>− Unblock {h}</div>
        ))}
      </div>
    </details>
  )
}

export function GuidedSetup() {
  const rules = useRules()
  const [base] = useState(() => parseSettings(JSON.stringify(rules)))
  const [target, setTarget] = useState<Destination>('browser')
  const [id, setId] = useState(base.activePolicyId)
  const [lines, setLines] = useState({ mustWork: '', mustBlock: '' })
  const [step, setStep] = useState(0)
  const [useChanges, setUseChanges] = useState(false)
  const [error, setError] = useState('')
  const [checked, setChecked] = useState<RulesSettings>(base)
  const [saved, setSaved] = useState<RulesSettings>()
  const [downloaded, setDownloaded] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const starting = useMemo(() => presetDraft(base, id), [base, id])
  const draft = step >= 2 ? checked : starting
  const review = useMemo(() => reviewDraft(draft, target), [draft, target])
  const selected = step === 3 && saved ? saved : useChanges ? review.proposed : draft
  const model = useChanges ? review.revised : review.model
  const checks = useChanges ? review.revisedChecks : review.checks
  const conflicts = checks.filter((c) => c.verdict !== 'pass')
  const limit = useMemo(
    () => transferProblem(selected, target, model.desktop.size),
    [selected, target, model.desktop.size],
  )
  const device = devices.find((d) => d.id === target)!
  const preset = policies.find((p) => p.id === selected.activePolicyId)
  const installLink =
    '/install?platform=' +
    (target === 'browser' ? 'browser' : /Windows/i.test(navigator.userAgent) ? 'windows' : 'mac')
  function go(next: number) {
    setError('')
    if (next < 2) setUseChanges(false)
    setStep(next)
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
  }
  function advance() {
    try {
      if (step === 0) go(1)
      else if (step === 1) {
        setChecked(prepareDraft(base, id, lines))
        setUseChanges(false)
        go(2)
      } else if (step === 2 && !limit && !conflicts.length) {
        rules.replaceSettings(selected)
        setSaved(selected)
        setDownloaded(false)
        go(3)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Review the addresses and try again.')
    }
  }
  function undo() {
    rules.replaceSettings(base)
    setSaved(undefined)
    go(2)
  }
  return (
    <>
      <header className="topbar overview-heading">
        <div>
          <h1 ref={heading} tabIndex={-1}>
            Guided setup
          </h1>
          <p className="topbar-copy">Choose what to block and check the tools you need.</p>
        </div>
        <Link to="/app" className="secondary-button">
          Overview <ArrowUpRight size={15} />
        </Link>
      </header>
      <div className="guide">
        <ol aria-label="Setup progress" className="guide-steps">
          {steps.map((label, i) => (
            <li key={label} aria-current={i === step ? 'step' : undefined} data-done={i < step}>
              <span>{i < step ? <Check size={15} /> : i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
        <div className="guide-layout">
          <section className="guide-card">
            {step === 0 && (
              <>
                <h2>Where do you want to block AI?</h2>
                <div className="guide-devices">
                  {devices.map(({ id, title, icon: Icon, copy }) => (
                    <button
                      type="button"
                      key={id}
                      aria-pressed={target === id}
                      onClick={() => setTarget(id)}
                    >
                      <Icon size={22} /> <strong>{title}</strong>
                      <span>{copy}</span>
                      {target === id && <CheckCircle2 size={16} />}
                    </button>
                  ))}
                </div>
                <label className="guide-label">
                  Start with a policy
                  <select value={id} onChange={(e) => setId(e.target.value)}>
                    {base.activePolicyId === 'custom' && (
                      <option value="custom">Your custom policy</option>
                    )}
                    {policies.map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <p>{preset?.tagline ?? 'Use your current category choices.'}</p>
                <p className="guide-help">
                  Your current exceptions and checks stay in place. Nothing changes until you save
                  the draft.
                </p>
              </>
            )}
            {step === 1 && (
              <>
                <h2>Which sites matter?</h2>
                <p>
                  Enter one address per line. Only the hostname is kept. Checks catch conflicts
                  without changing permissions.
                </p>
                <div className="guide-fields">
                  {requirements.map((kind) => (
                    <label className="guide-label" key={kind}>
                      {intentions[kind]}
                      <textarea
                        rows={4}
                        spellCheck={false}
                        autoComplete="off"
                        autoCapitalize="none"
                        maxLength={65536}
                        placeholder={kind === 'mustWork' ? 'api.openai.com' : 'chatgpt.com'}
                        value={lines[kind]}
                        onChange={(e) => {
                          setLines({ ...lines, [kind]: e.target.value })
                          setError('')
                        }}
                      />
                    </label>
                  ))}
                </div>
                <div className="guide-row">
                  <button
                    className="guide-quiet"
                    type="button"
                    onClick={() => {
                      setLines({
                        mustWork: [lines.mustWork, 'api.openai.com'].filter(Boolean).join('\n'),
                        mustBlock: [lines.mustBlock, 'chatgpt.com'].filter(Boolean).join('\n'),
                      })
                      setError('')
                    }}
                  >
                    Add developer example
                  </button>
                  <small>Optional · checked locally</small>
                </div>
                {checks.length > 0 && (
                  <details>
                    <summary>Existing checks ({checks.length})</summary>
                    {checks.map((c) => (
                      <p key={c.kind + c.host}>
                        {intentions[c.kind]} · {c.host}
                      </p>
                    ))}
                    <Link to="/app/impact">Edit existing checks in Impact</Link>
                  </details>
                )}
              </>
            )}
            {step === 2 && (
              <>
                <h2>
                  {conflicts.length
                    ? 'Review conflicts'
                    : useChanges
                      ? 'Review proposed rules'
                      : 'Review your policy'}
                </h2>
                <p>
                  {checks.length
                    ? checks.length -
                      conflicts.length +
                      ' of ' +
                      checks.length +
                      ' checks match this draft on ' +
                      device.title.toLowerCase() +
                      '.'
                    : 'No site checks added. Review the changes below or go back to add a check.'}
                </p>
                <div className="guide-checks">
                  {checks.map((c) => (
                    <div key={c.kind + c.host} data-conflict={c.verdict !== 'pass'}>
                      {c.verdict === 'pass' ? (
                        <CheckCircle2 size={17} />
                      ) : (
                        <TriangleAlert size={17} />
                      )}
                      <div>
                        <strong>{c.host}</strong>
                        <small>
                          {intentions[c.kind]} ·{' '}
                          {c.verdict === 'pass' ? 'Predicted match' : 'Conflict'}
                        </small>
                        <p>{c.reason}</p>
                      </div>
                    </div>
                  ))}
                </div>
                {review.canResolve && (
                  <div className="guide-fix">
                    <strong>
                      {useChanges ? 'Included in this preview' : 'Proposed exceptions'}
                    </strong>
                    {[...review.additions.allowDomains].map((host) => (
                      <p key={host}>
                        Allow <b>{host}</b>
                      </p>
                    ))}
                    {[...review.additions.blockDomains].map((host) => (
                      <p key={host}>
                        Block <b>{host}</b>
                      </p>
                    ))}
                    <p>
                      Each browser rule covers the name and all subdomains. Desktop blocking uses
                      exact entries and www aliases. This draft can affect both apps.
                    </p>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setUseChanges(!useChanges)}
                    >
                      {useChanges ? 'Remove proposed changes' : 'Preview fixes'}
                    </button>
                  </div>
                )}
                {conflicts.length > 0 && !review.canResolve && (
                  <p className="guide-warning">
                    These checks need a manual decision. Go back to revise them or{' '}
                    <Link to="/app/impact">inspect the rules in Impact</Link>. Existing exceptions
                    will be preserved.
                  </p>
                )}
                <Differences base={base} draft={selected} target={target} />
                {limit && <p className="guide-warning">{limit}</p>}
                <p className="guide-help">
                  Saving updates this workspace only. The app will ask for approval separately.
                </p>
              </>
            )}
            {step === 3 && saved && (
              <>
                <h2>
                  Take your policy to {target === 'browser' ? 'your browser' : 'your computer'}
                </h2>
                <p>Draft saved. Use the app to turn on protection.</p>
                <ol className="guide-instructions">
                  <li>
                    <a href={installLink} target="_blank" rel="noreferrer">
                      Open {device.title.toLowerCase()} installation guide{' '}
                      <ArrowUpRight size={14} />
                    </a>
                    <p>Skip this if you already have the app.</p>
                  </li>
                  <li>
                    <strong>Transfer your settings</strong>
                    <p>This private file includes exceptions and checks.</p>
                    <button
                      className="primary-button"
                      onClick={() => {
                        downloadText('aegis-policy.json', createPolicyBackup(saved))
                        setDownloaded(true)
                      }}
                    >
                      <Download size={16} />
                      {downloaded ? 'Download again' : 'Download policy'}
                    </button>
                  </li>
                  <li>
                    <strong>Review and apply in the app</strong>
                    <p>
                      {target === 'browser'
                        ? 'Open Import a policy or view proof in the extension. Choose the JSON file and apply the reviewed policy. Turn off active schedules first.'
                        : 'Choose Import policy JSON in the desktop app. Check the changes and approve the system prompt to apply.'}
                    </p>
                  </li>
                </ol>
                <div className="guide-row">
                  <button type="button" onClick={undo} className="guide-quiet">
                    <RotateCcw size={15} />
                    Undo draft save
                  </button>
                  <Link to="/app" className="secondary-button">
                    Done <Check size={16} />
                  </Link>
                </div>
                <small>
                  Undo only restores your workspace. Installed rules stay on the device.
                </small>
              </>
            )}
            {error && (
              <p role="alert" className="guide-warning">
                {error}
              </p>
            )}
            {step !== 3 && (
              <div className="guide-actions">
                {step > 0 && (
                  <button type="button" className="guide-quiet" onClick={() => go(step - 1)}>
                    <ArrowLeft size={16} />
                    Back
                  </button>
                )}
                <button
                  type="button"
                  className="primary-button"
                  onClick={advance}
                  disabled={step === 2 && (!!limit || !!conflicts.length)}
                >
                  {
                    [
                      'Continue',
                      'Review policy',
                      useChanges ? 'Approve changes and save' : 'Save draft and continue',
                    ][step]
                  }{' '}
                  <ArrowRight size={16} />
                </button>
              </div>
            )}
          </section>
          <aside className="guide-aside">
            <section className="guide-summary">
              <span>
                {step === 3 ? <MonitorCheck size={17} /> : <ShieldCheck size={17} />}{' '}
                {step === 3 ? 'Saved draft' : 'Policy preview'} · {device.title}
              </span>
              <h2>{preset?.name ?? 'Custom policy'}</h2>
              <div className="guide-stats" aria-live="polite">
                <div>
                  <b>{target === 'browser' ? model.blocked.length : model.desktop.size}</b>
                  {target === 'browser' ? 'Block rules' : 'Exact entries'}
                </div>
                <div>
                  <b>{selected.allowDomains.length}</b>Allow rules
                </div>
                <div>
                  <b>{model.differences.length}</b>App differences
                </div>
              </div>
            </section>
            {step === 3 && saved ? (
              <ReceiptCheck settings={saved} target={target} />
            ) : (
              <section className="guide-scope">
                <h3>How this works</h3>
                <p>{destinations[target]}</p>
                <p>Websites that share a hostname cannot be separated by account or URL path.</p>
                {model.differences.length > 0 && (
                  <details>
                    <summary>Compare {model.differences.length} catalog differences</summary>
                    {model.differences.map((item) => (
                      <p key={item.host}>
                        <b>{item.host}</b>
                        <br />
                        Blocked on{' '}
                        {model.trace(item.host, 'browser').blocked
                          ? 'browser only'
                          : 'desktop only'}
                      </p>
                    ))}
                  </details>
                )}
                <small>
                  <LockKeyhole size={14} /> Your checks stay on this device unless you transfer
                  them.
                </small>
              </section>
            )}
          </aside>
        </div>
      </div>
    </>
  )
}
