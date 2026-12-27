import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  CalendarDays,
  FlaskConical,
  Layers3,
  MonitorSmartphone,
  BookmarkPlus,
  Check,
  ChevronDown,
  Columns2,
  Globe,
  Laptop,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { Link } from '../../components/Link'
import { canonicalHost, rulePack } from '../../lib/blocklists'
import { compileImpact } from '../../lib/impact'
import { policies } from '../../lib/policies'
import { useRules } from '../../lib/rules-context'
import { useWeek } from '../../lib/week-context'
import { weekStats, duration } from '../../lib/week'
import { navigate } from '../../router'
import './impact.css'
import './overview.css'

const targets = [
  { id: 'browser', label: 'Browser', Icon: Globe },
  { id: 'desktop', label: 'Desktop', Icon: Laptop },
] as const

function conflictCount(count: number, target: string) {
  return count + ' ' + target + (count === 1 ? ' conflict' : ' conflicts')
}

export function PolicyOverview() {
  const rules = useRules()
  const [{ present: week }] = useWeek()
  const { minutes } = weekStats(week.plan)
  const model = useMemo(() => compileImpact(rules), [rules])
  const checks = useMemo(
    () => targets.map(({ id }) => model.check(id).filter((check) => check.verdict === 'conflict')),
    [model],
  )
  const [browserConflicts, desktopConflicts] = checks
  const hasChecks = !!(rules.mustBlock?.length || rules.mustWork?.length)
  const [query, setQuery] = useState('api.openai.com')
  const categoryCount = Object.values(rules.enabledCategories).filter(Boolean).length
  const current = policies.find((policy) => policy.id === rules.activePolicyId)
  const host = canonicalHost(query)
  const traces = host ? targets.map(({ id }) => model.trace(host, id)) : null
  const differs = traces && traces[0].blocked !== traces[1].blocked
  const differenceCount = model.differences.length

  return (
    <>
      <div className="overview-grid">
        <section className="policy-hero" aria-label="Current policy summary">
          <div className="policy-hero-top">
            <span>
              <ShieldCheck size={19} />
              Current policy
            </span>
            <label className="quick-switch">
              Switch preset <ChevronDown size={15} />
              <select
                value={rules.activePolicyId}
                aria-label="Switch preset"
                onChange={(event) => rules.applyPolicy(event.target.value)}
              >
                {!current && (
                  <option value="custom" disabled>
                    Custom policy
                  </option>
                )}
                {policies.map((policy) => (
                  <option key={policy.id} value={policy.id}>
                    {policy.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="policy-hero-title" key={rules.activePolicyId}>
            <h2>{current?.name ?? 'Custom policy'}</h2>
            <p>{current?.tagline ?? 'Choose categories or start with a preset.'}</p>
          </div>
          <dl className="policy-totals" aria-live="polite">
            <div>
              <dt>Block rules</dt>
              <dd>{rules.activeDomains.length}</dd>
            </div>
            <div>
              <dt>Exceptions</dt>
              <dd>{rules.allowDomains.length + rules.blockDomains.length}</dd>
            </div>
            <div>
              <dt>Strict mode</dt>
              <dd>{rules.strictMode ? 'On' : 'Off'}</dd>
            </div>
          </dl>
          <div className="policy-links">
            <Link to="/app/library">
              <BookmarkPlus size={16} />
              Save this policy
              <ArrowUpRight size={15} />
            </Link>
            <Link to="/app/planner">
              <Columns2 size={16} />
              Compare policies
              <ArrowUpRight size={15} />
            </Link>
          </div>
        </section>
        <section className="overview-categories" aria-label="Blocked categories">
          <header>
            <h2>Categories</h2>
            <span>
              {categoryCount} of {rulePack.categories.length} on
            </span>
          </header>
          {rulePack.categories.map((category) => (
            <button
              type="button"
              key={category.id}
              role="switch"
              aria-checked={rules.enabledCategories[category.id]}
              aria-label={category.name}
              onClick={() => rules.toggleCategory(category.id)}
            >
              <span className="category-dot" style={{ backgroundColor: category.color }} />
              {category.name}
              <span className="category-switch">
                <span>
                  <Check size={11} strokeWidth={3} />
                </span>
              </span>
            </button>
          ))}
        </section>
      </div>
      <section
        className="impact-summary"
        data-warning={browserConflicts.length + desktopConflicts.length > 0}
      >
        <div aria-live="polite">
          <strong>
            {hasChecks
              ? conflictCount(browserConflicts.length, 'browser') +
                ' · ' +
                conflictCount(desktopConflicts.length, 'desktop')
              : 'Check the impact before installing'}
          </strong>
          <p>
            {differenceCount === 0
              ? 'Both apps agree on every catalog domain.'
              : differenceCount +
                (differenceCount === 1 ? ' catalog domain differs' : ' catalog domains differ') +
                ' between browser and desktop.'}
            {!hasChecks && ' Add checks for tools you rely on.'}
          </p>
        </div>
        <Link className="secondary-button" to="/app/impact">
          Review impact <ArrowUpRight size={15} />
        </Link>
      </section>
      <nav aria-label="Tools for your draft" className="overview-tasks">
        <Link to="/app/spaces">
          <Layers3 size={21} />
          <span>
            <b>Explore spaces</b>
            <small>Policy and week together</small>
          </span>
          <ArrowUpRight size={16} />
        </Link>
        <Link to="/app/lab">
          <FlaskConical size={21} />
          <span>
            <b>Test a list of sites</b>
            <small>Compare up to 500 sites</small>
          </span>
          <ArrowUpRight size={16} />
        </Link>
        <Link to="/app/week">
          <CalendarDays size={21} />
          <span>
            <b>Plan your week</b>
            <small>
              {week.label} · {duration(minutes)} preview
            </small>
          </span>
          <ArrowUpRight size={16} />
        </Link>
        <Link to="/app/devices">
          <MonitorSmartphone size={21} />
          <span>
            <b>Check your devices</b>
            <small>Compare files and receipts</small>
          </span>
          <ArrowUpRight size={16} />
        </Link>
      </nav>
      <section className="overview-lookup" aria-label="Policy preview">
        <div>
          <label htmlFor="preview-domain">Check a website</label>
          <div className="overview-input">
            <Search size={17} />
            <input
              type="text"
              id="preview-domain"
              value={query}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              aria-describedby="preview-help"
              aria-invalid={!!query.trim() && !host}
              onChange={(event) => setQuery(event.target.value)}
              onBlur={() => {
                if (host) setQuery(host)
              }}
              placeholder="example.com"
              maxLength={2048}
            />
          </div>
          <p id="preview-help">Local preview only. No site visit.</p>
        </div>
        <div className="overview-results" aria-live="polite" aria-atomic="true">
          {host && traces ? (
            <>
              <div className="preview-heading">
                <span data-differs={differs}>
                  {differs ? 'Different outcomes' : 'Same outcome'}
                </span>
                <button type="button" onClick={() => navigate('/app/impact', host)}>
                  Review this site <ArrowUpRight size={14} />
                </button>
              </div>
              {targets.map(({ id, Icon, label }, index) => {
                const trace = traces[index]
                const conflict = checks[index].find((check) => check.host === host)
                return (
                  <div key={id} className="overview-trace">
                    <div>
                      <Icon size={16} />
                      {label}
                      <strong data-blocked={trace.blocked}>
                        {trace.blocked ? 'Would block' : 'Would allow'}
                      </strong>
                    </div>
                    <p>{trace.reason}</p>
                    {conflict && (
                      <p className="preview-conflict">
                        Conflict ·{' '}
                        {conflict.kind === 'mustWork' ? 'Must keep working' : 'Must block'}
                      </p>
                    )}
                  </div>
                )
              })}
            </>
          ) : (
            <p>
              {query.trim()
                ? 'Enter a valid domain or website address.'
                : 'Check how this policy would treat a website.'}
            </p>
          )}
        </div>
      </section>
    </>
  )
}
