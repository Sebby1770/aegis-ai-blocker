import { useMemo, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleCheck,
  Columns3,
  FileDown,
  Globe2,
  Laptop,
  LockKeyhole,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
} from 'lucide-react'
import type { Link as DashboardLink } from '../../components/Link'
import { rulePack } from '../../lib/blocklists'
import { catalog } from '../../lib/impact'
import { compareDrafts, intentions, requirements } from '../../lib/guided-setup'
import {
  comparePolicies,
  comparisonReport,
  examples,
  rankPlans,
  withExample,
  type Plan,
  type Priority,
} from '../../lib/planner'
import { useRules } from '../../lib/rules-context'
import { createPolicyBackup } from '../../lib/policy-backup'
import { downloadText } from '../../lib/download'
import type { RulesSettings } from '../../lib/rules-storage'
import { PolicyTransfer } from './PolicyTransfer'
import './planner.css'

const devices = ['browser', 'desktop'] as const
const label = { browser: 'Browser', desktop: 'Desktop' }
const snapshot = (s: RulesSettings) =>
  createPolicyBackup(
    { ...s, mustWork: s.mustWork ?? [], mustBlock: s.mustBlock ?? [] },
    new Date(0),
  )

function RuleChanges({ base, plan }: { base: RulesSettings; plan: Plan }) {
  const diffs = useMemo(
    () => devices.map((device) => ({ device, ...compareDrafts(base, plan.settings, device) })),
    [base, plan],
  )
  return (
    <div className="plan-diffs">
      {diffs.map(({ device, added, removed }) => (
        <details key={device}>
          <summary>
            {label[device]} · {added.length} newly blocked, {removed.length} unblocked
          </summary>
          <p>
            Known names and aliases compared with your current draft. Browser changes can also
            affect unlisted subdomains.
          </p>
          <div>
            {added.map((h) => (
              <p key={h}>+ Block {h}</p>
            ))}
            {removed.map((h) => (
              <p key={h}>− Unblock {h}</p>
            ))}
          </div>
        </details>
      ))}
    </div>
  )
}

type Navigation = { Link?: typeof DashboardLink }
function ReviewPlan({ plan, approve, Link }: Navigation & { plan: Plan; approve: () => void }) {
  const rules = useRules()
  const [filter, setFilter] = useState(false)
  const rows = filter ? plan.rows.filter((row) => !row.pass) : plan.rows
  const highRisk = catalog.filter(
    (c) => c.risk === 'high' && plan.block.some((b) => c.host === b || c.host.endsWith('.' + b)),
  )
  return (
    <section className="plan-panel plan-review" aria-label="Proposed policy">
      <div className="plan-title">
        <div>
          <span className="plan-kicker">Proposed draft</span>
          <h2>{plan.name}</h2>
        </div>
        <span className="plan-status" data-ok={plan.ready}>
          {plan.ready ? <CircleCheck size={16} /> : <TriangleAlert size={16} />}
          {plan.rows.length - plan.conflicts} of {plan.rows.length} sites match both
        </span>
      </div>
      <div className="plan-counts">
        <span>
          <Globe2 size={17} /> <b>{plan.browserCount}</b> browser rules
        </span>
        <span>
          <Laptop size={17} /> <b>{plan.desktopCount}</b> desktop entries
        </span>
      </div>
      {plan.changes > 0 && (
        <div className="plan-fixes">
          <strong>Proposed exceptions</strong>
          <div>
            {plan.allow.map((h) => (
              <p key={h}>
                Allow <b>{h}</b>
              </p>
            ))}
            {plan.block.map((h) => (
              <p key={h}>
                Block <b>{h}</b>
              </p>
            ))}
          </div>
          <small>
            Each browser exception also applies to subdomains. Desktop blocks the exact name and its
            www alias. Allow rules take priority.
          </small>
          {!!highRisk.length && (
            <p>
              Shared domains may affect other tools. Review {highRisk.map((c) => c.host).join(', ')}{' '}
              carefully.
            </p>
          )}
        </div>
      )}
      {plan.conflicts > 0 && (
        <div className="plan-warning">
          <strong>Needs a manual decision</strong>
          <p>
            These checks cannot all pass without changing an existing rule or widening a request.
            Edit the list
            {Link && (
              <>
                {' '}
                or <Link to="/app/impact">review exceptions in Impact</Link>
              </>
            )}
            .
          </p>
          <label>
            <input type="checkbox" checked={filter} onChange={(e) => setFilter(e.target.checked)} />{' '}
            Only show conflicting sites
          </label>
        </div>
      )}
      {plan.problems.map((p) => (
        <p className="plan-warning" key={p}>
          {p}
        </p>
      ))}
      <div className="plan-table">
        <div className="plan-columns">
          <span>Site check</span>
          <span>Browser</span>
          <span>Desktop</span>
        </div>
        <div className="plan-rows">
          {rows.map((row) => (
            <details key={row.host}>
              <summary className="plan-columns">
                <span>
                  <ChevronRight size={15} />
                  <span>
                    <b>{row.host}</b>
                    <small>{intentions[row.kind]}</small>
                  </span>
                </span>
                {devices.map((device) => (
                  <span key={device} data-ok={row[device].verdict === 'pass'}>
                    {row[device].verdict === 'pass' ? (
                      <Check size={14} aria-label="Matches" />
                    ) : (
                      <TriangleAlert size={14} aria-label="Conflict" />
                    )}
                    {row[device].blocked ? 'Block' : 'Allow'}
                  </span>
                ))}
              </summary>
              {devices.map((device) => (
                <p key={device}>
                  <b>{label[device]}</b> · {row[device].reason}
                </p>
              ))}
            </details>
          ))}
        </div>
      </div>
      <details className="plan-coverage">
        <summary>
          {plan.coverage} of {catalog.length} catalog names blocked in both apps
        </summary>
        {plan.categoryCoverage.map((c) => (
          <div key={c.id}>
            <span>{c.name}</span>
            <meter value={c.blocked} max={c.total} aria-label={c.name} />
            <b>
              {c.blocked} / {c.total}
            </b>
          </div>
        ))}
      </details>
      <RuleChanges base={rules} plan={plan} />
      <p>
        Saving updates this workspace only. Installed rules stay unchanged until you apply the file
        in each app.
      </p>
      <button className="primary-button" type="button" disabled={!plan.ready} onClick={approve}>
        <Check size={16} />
        Approve and save draft
      </button>
    </section>
  )
}

type Result = { plans: Plan[]; base: string }
export function Planner({ Link }: Navigation) {
  const rules = useRules()
  const [lines, setLines] = useState({ mustWork: '', mustBlock: '' })
  const [error, setError] = useState('')
  const [priority, setPriority] = useState<Priority>('exceptions')
  const [result, setResult] = useState<Result>()
  const [selected, setSelected] = useState('')
  const [approved, setApproved] = useState<Plan>()
  const heading = useRef<HTMLHeadingElement>(null)
  const current = useMemo(() => snapshot(rules), [rules])
  const existing = (rules.mustWork?.length ?? 0) + (rules.mustBlock?.length ?? 0)
  const ranked = useMemo(
    () => (result ? rankPlans(result.plans, priority) : []),
    [result, priority],
  )
  const plan = ranked.find((p) => p.id === selected) ?? ranked[0]
  const saved = approved && snapshot(approved.settings) === current
  const stale = result && result.base !== current
  function top() {
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    try {
      const plans = comparePolicies(rules, lines)
      setResult({ plans, base: current })
      setSelected('')
      setError('')
      setApproved(undefined)
      top()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Check your addresses.')
    }
  }
  function edit() {
    setApproved(undefined)
    setResult(undefined)
    setError('')
    top()
  }
  return (
    <>
      <header className="topbar overview-heading">
        <div>
          <h1 tabIndex={-1} ref={heading}>
            Policy planner
          </h1>
          <p className="topbar-copy">Find one policy for your browser and computer.</p>
        </div>
        {Link && (
          <Link to="/app/setup" className="secondary-button">
            Guided setup <ArrowUpRight size={15} />
          </Link>
        )}
      </header>
      <div className="planner">
        {approved && saved ? (
          <section className="plan-done plan-panel">
            <CircleCheck size={32} />
            <h2>
              {approved.name}{' '}
              {Link && rules.draftStatus === 'saved'
                ? 'saved to this workspace'
                : 'ready in this tab'}
            </h2>
            <p>
              All {approved.rows.length} sites passed both predictions. Your private file includes
              the checks and exceptions. Share it only with the intended device.
            </p>
            <PolicyTransfer settings={approved.settings} />
            <div className="plan-devices">
              <article>
                <Globe2 />
                <h3>Browser extension</h3>
                <p>
                  End focus sessions and turn off the schedule. Open{' '}
                  <b>Import a policy or view proof</b>, choose the file and review the change.
                </p>
              </article>
              <article>
                <Laptop />
                <h3>Desktop app</h3>
                <p>
                  Choose <b>Import policy JSON</b> in Library, review the changes and apply them.
                  Approve the system prompt.
                </p>
              </article>
              <article>
                <Smartphone />
                <h3>iPhone and iPad</h3>
                <p>
                  In the companion app, import the file and review its site checks. The companion
                  can apply reviewed rules in Safari. Other apps stay unchanged.
                </p>
              </article>
            </div>
            <p>
              Existing checks on either device can still prevent installation. After applying, use{' '}
              <b>Check installed rules</b> on the dashboard to compare each receipt.
            </p>
            <div className="plan-row">
              <button
                className="plan-text"
                onClick={() => {
                  setLines({ mustWork: '', mustBlock: '' })
                  edit()
                }}
              >
                Compare more sites
              </button>
              {Link && (
                <Link to="/app/devices" className="secondary-button">
                  Check devices <ArrowRight size={15} />
                </Link>
              )}
            </div>
          </section>
        ) : result && plan && !stale && !approved ? (
          <>
            <div className="plan-row plan-tools">
              <button className="plan-text" onClick={edit}>
                <ArrowLeft size={16} />
                Edit sites
              </button>
              <button
                className="plan-text"
                onClick={() =>
                  downloadText(
                    'aegis-comparison.json',
                    JSON.stringify(comparisonReport(ranked, priority), null, 2),
                  )
                }
              >
                <FileDown size={16} />
                Download report without site names
              </button>
            </div>
            <div className="plan-results">
              <section className="plan-panel plan-picks">
                <label>
                  Prioritize
                  <select
                    value={priority}
                    onChange={(e) => {
                      setPriority(e.target.value as Priority)
                      setSelected('')
                    }}
                  >
                    <option value="exceptions">Fewest new exceptions</option>
                    <option value="coverage">Most catalog names blocked</option>
                  </select>
                </label>
                <p>
                  {priority === 'coverage'
                    ? 'Ranks by names blocked on both apps, then fewer exceptions.'
                    : 'Ranks by fewer new exceptions, then fewer category and strict mode changes.'}{' '}
                  Compatible options come first.
                </p>
                <div className="plan-options" role="group" aria-label="Compare policies">
                  {ranked.map((p, i) => (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={p.id === plan.id}
                      onClick={() => setSelected(p.id)}
                    >
                      <span>
                        {i === 0 && p.ready && <small>Best match</small>}
                        <strong>{p.name}</strong>
                        <span>
                          {p.ready
                            ? p.changes +
                              (p.changes === 1 ? ' new exception · ' : ' new exceptions · ') +
                              p.coverage +
                              ' blocked on both'
                            : 'Review needed'}
                        </span>
                      </span>
                      {p.id === plan.id ? <CircleCheck size={17} /> : <ChevronRight size={17} />}
                    </button>
                  ))}
                </div>
              </section>
              <ReviewPlan
                Link={Link}
                key={plan.id}
                plan={plan}
                approve={() => {
                  rules.replaceSettings(plan.settings)
                  setApproved(plan)
                  top()
                }}
              />
            </div>
          </>
        ) : (
          <div className="plan-intro">
            <form className="plan-panel plan-form" onSubmit={submit}>
              <div>
                <h2>What needs to work?</h2>
                <p>
                  Enter one site per line. Only the hostname is kept. Your existing checks and
                  exceptions stay in place.
                </p>
              </div>
              {(stale || approved) && (
                <p className="plan-warning" role="status">
                  Your draft changed. Compare again to review the latest settings.
                </p>
              )}
              <div className="plan-presets">
                <small>Add an example</small>
                {examples.map((example) => (
                  <button
                    type="button"
                    key={example.name}
                    onClick={() => {
                      setLines(withExample(lines, example))
                      setError('')
                    }}
                  >
                    {example.name}
                  </button>
                ))}
              </div>
              <div className="plan-inputs">
                {requirements.map((kind) => (
                  <label key={kind}>
                    {intentions[kind]}
                    <textarea
                      rows={5}
                      spellCheck={false}
                      autoCapitalize="none"
                      autoComplete="off"
                      maxLength={65536}
                      value={lines[kind]}
                      placeholder={kind === 'mustWork' ? 'api.openai.com' : 'chatgpt.com'}
                      onChange={(e) => {
                        setLines({ ...lines, [kind]: e.target.value })
                        setError('')
                      }}
                    />
                  </label>
                ))}
              </div>
              {existing > 0 && (
                <details>
                  <summary>Existing site checks ({existing})</summary>
                  {requirements.map((kind) =>
                    (rules[kind] ?? []).map((host) => (
                      <p key={host + kind}>
                        {host} · {intentions[kind]}{' '}
                        {!Link && (
                          <button
                            type="button"
                            className="plan-text"
                            aria-label={'Remove ' + host}
                            onClick={() => {
                              rules.replaceSettings({
                                ...rules,
                                [kind]: rules[kind]?.filter((h) => h !== host),
                              })
                              setError('')
                            }}
                          >
                            Remove
                          </button>
                        )}
                      </p>
                    )),
                  )}
                  {Link && <Link to="/app/impact">Manage existing checks</Link>}
                </details>
              )}
              {error && (
                <p className="plan-warning" role="alert">
                  {error}
                </p>
              )}
              <div className="plan-row">
                <button
                  className="plan-text"
                  type="button"
                  onClick={() => {
                    setLines({ mustWork: '', mustBlock: '' })
                    setError('')
                  }}
                >
                  Clear entries
                </button>
                <button type="submit" className="primary-button">
                  Compare policies <ArrowRight size={16} />
                </button>
              </div>
            </form>
            <aside className="plan-sidebar">
              <section className="plan-scene">
                <Columns3 size={20} />
                <h2>
                  One list.
                  <br />
                  Two rule checks.
                </h2>
                <p>Compare how each preset handles your sites before changing a single rule.</p>
              </section>
              <section className="plan-panel plan-notes">
                <div>
                  <Globe2 />
                  <div>
                    <h3>Browser</h3>
                    <p>A block on openai.com also covers api.openai.com.</p>
                  </div>
                </div>
                <div>
                  <Laptop />
                  <div>
                    <h3>Desktop</h3>
                    <p>Each hostname needs its own entry. Aegis adds www aliases automatically.</p>
                  </div>
                </div>
                <div>
                  <LockKeyhole />
                  <div>
                    <h3>Private by default</h3>
                    <p>Comparisons run on this device without visiting the sites.</p>
                  </div>
                </div>
              </section>
            </aside>
          </div>
        )}
        <div className="plan-foot">
          <ShieldCheck size={16} />
          Predictions use catalog {rulePack.version}. Test important sites after installation.
        </div>
      </div>
    </>
  )
}
