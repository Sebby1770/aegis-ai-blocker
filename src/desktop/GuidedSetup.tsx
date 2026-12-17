import { useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FilePenLine,
  LockKeyhole,
  Search,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { rulePack } from '../lib/blocklists'
import { intentions, requirements } from '../lib/guided-setup'
import { examples, withExample } from '../lib/planner'
import type { Requirement } from '../lib/impact'
import type { RulesSettings } from '../lib/rules-storage'
import {
  compareDesktopRules,
  desktopDomains,
  desktopPolicyId,
  desktopPolicyName,
} from './desktop-rules'
import {
  chooseDesktopPreset,
  desktopPolicies,
  matchingServices,
  planDesktopSetup,
  type SetupPlan,
} from './setup'
import type { DesktopStatus } from './types'
import './setup.css'

type Props = {
  settings: RulesSettings
  installed: DesktopStatus | null
  disabled: boolean
  startWithSites: boolean
  cancel: () => void
  manageChecks: () => void
  save: (next: RulesSettings, review: boolean) => void
}

const goals: Record<string, string> = {
  standard: 'Cover all five categories and skip strict-only services.',
  focus: 'Limit chat, search and generators. Keep coding tools in reach.',
  'child-safe': 'Include shared services in chat, search and image generation.',
  'strict-no-ai': 'Include every listed service, even shared endpoints.',
  'school-exam': 'Use the full catalog for an assessment setting.',
  workplace: 'Limit chat and generators while keeping search available.',
  'creative-allowed': 'Keep design and coding tools. Limit chat, search and APIs.',
  'research-no-chat': 'Keep search, coding tools and APIs for research.',
  custom: 'Keep your current category and strict mode settings.',
}

type Lines = Record<Requirement, string>
const blank = { mustWork: '', mustBlock: '' }

function ServicePicker({
  add,
}: {
  add: (kind: Requirement, domains: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const results = matchingServices(query)
  return (
    <details className="setup-catalog">
      <summary>
        <Search size={15} /> Find sites by service name <ChevronRight size={15} />
      </summary>
      <label className="search-box">
        <Search size={15} />
        <input
          type="search"
          aria-label="Find a service"
          spellCheck={false}
          autoComplete="off"
          placeholder="Try ChatGPT, Claude or a website name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <p>
        Choose a goal to add all listed names for that service. You can edit individual
        lines below.
      </p>
      <div className="setup-services" key={query}>
        {results.map((service) => (
          <div key={service.name}>
            <div>
              <strong>{service.name}</strong>
              <small>{service.domains.join(' · ')}</small>
              {service.note && <small>{service.note}</small>}
            </div>
            <div>
              {requirements.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="refresh"
                  aria-label={intentions[kind] + ' for ' + service.name}
                  onClick={() => add(kind, service.domains)}
                >
                  {intentions[kind]}
                </button>
              ))}
            </div>
          </div>
        ))}
        {!results.length && <p>No matches. Enter the website directly below.</p>}
      </div>
    </details>
  )
}

function RuleDiff({
  changes,
  label,
}: {
  changes: ReturnType<typeof compareDesktopRules>
  label: string
}) {
  return (
    <details className="setup-diff">
      <summary>
        {label} · {changes.added.length} to block, {changes.removed.length} to remove
      </summary>
      <div tabIndex={0} role="region" aria-label={label}>
        {changes.added.map((host) => (
          <p key={host}>+ Block {host}</p>
        ))}
        {changes.removed.map((host) => (
          <p key={host}>− Remove block for {host}</p>
        ))}
        <small>{changes.kept.length} existing entries unchanged</small>
      </div>
    </details>
  )
}

function Results({
  plan,
  revised,
  toggle,
  live,
}: {
  plan: SetupPlan
  revised: boolean
  toggle: () => void
  live: ReturnType<typeof compareDesktopRules> | null
}) {
  const shown = revised && plan.proposed ? plan.proposed : plan.original
  const { checks, conflicts, entries, problem } = shown
  const [onlyConflicts, setOnlyConflicts] = useState(false)
  const rows = onlyConflicts && conflicts.length ? conflicts : checks
  return (
    <>
      <div className="setup-counts">
        <div>
          <strong>
            {checks.length
              ? checks.length - conflicts.length + ' / ' + checks.length
              : 'None'}
          </strong>
          <small>Site checks matched</small>
        </div>
        <div>
          <strong>{entries.length}</strong>
          <small>Exact entries with aliases</small>
        </div>
        <div>
          <strong>{plan.addedChecks}</strong>
          <small>New checks to remember</small>
        </div>
      </div>
      {problem && (
        <p className="warning" role="alert">
          {problem}
        </p>
      )}
      {plan.proposed && (
        <div className={'setup-proposal' + (revised ? ' resolved' : '')}>
          <div aria-live="polite">
            <strong>
              {revised
                ? 'All desktop checks match with these fixes'
                : 'Proposed fixes for ' +
                  conflicts.length +
                  (conflicts.length === 1 ? ' conflict' : ' conflicts')}
            </strong>
            <div className="setup-fixes">
              {plan.allows.map((host) => (
                <span key={host}>Allow {host}</span>
              ))}
              {plan.blocks.map((host) => (
                <span key={host}>Block {host}</span>
              ))}
            </div>
            <p>
              {!!plan.allows.length &&
                'Allowing a name also excludes its listed subdomains. '}
              {!!plan.blocks.length &&
                'Each block adds the exact name and its www alias.'}
            </p>
          </div>
          <button className="refresh" onClick={toggle}>
            {revised ? 'Remove fixes' : 'Preview fixes'}
          </button>
        </div>
      )}
      {!!conflicts.length && !plan.proposed && (
        <p className="warning" role="alert">
          <AlertTriangle size={17} />
          No safe automatic fix. Check your entries for parent domains, www aliases and
          existing exceptions. Edit sites or try another policy.
        </p>
      )}
      {checks.length > 0 && (
        <div>
          <div className="setup-check-heading">
            <strong>Predicted on this computer</strong>
            {!!conflicts.length && (
              <button
                className="review-button"
                aria-pressed={onlyConflicts}
                onClick={() => setOnlyConflicts(!onlyConflicts)}
              >
                {onlyConflicts ? 'Show all checks' : 'Show conflicts only'}
              </button>
            )}
          </div>
          <div
            className="setup-checks"
            role="region"
            aria-label="Site predictions"
            tabIndex={0}
          >
            {rows.map(({ host, kind, reason, source, blocked, verdict }) => (
              <details key={host} data-conflict={verdict !== 'pass'}>
                <summary>
                  <span>
                    <ChevronRight size={14} />
                    {host}
                  </span>
                  <span>{intentions[kind]}</span>
                  <span>
                    {verdict === 'pass' ? (
                      <CheckCircle2 size={15} aria-label="Matches" />
                    ) : (
                      <AlertTriangle size={15} aria-label="Conflict" />
                    )}
                    {blocked ? 'Block' : 'No block'}
                  </span>
                </summary>
                <p>
                  {reason}
                  {source && ' · ' + source}
                </p>
              </details>
            ))}
          </div>
        </div>
      )}
      {shown.highRisk.length > 0 && (
        <p className="warning">
          <AlertTriangle size={16} />
          Shared domains may affect other tools. Review {shown.highRisk.join(', ')}{' '}
          before applying.
        </p>
      )}
      <div className="setup-diffs">
        <RuleDiff changes={shown.changes} label="Compared with your draft" />
        {live ? (
          <RuleDiff changes={live} label="Compared with installed rules" />
        ) : (
          <p>Installed rules unavailable. Check status again before applying.</p>
        )}
      </div>
      <small>
        Saving changes your draft only. Verify important sites after applying the policy.
      </small>
    </>
  )
}

export function GuidedSetup({
  settings,
  installed,
  disabled,
  startWithSites,
  save,
  cancel,
  manageChecks,
}: Props) {
  const [id, setId] = useState(() => desktopPolicyId(settings))
  const [step, setStep] = useState(startWithSites ? 1 : 0)
  const [lines, setLines] = useState<Lines>(blank)
  const [error, setError] = useState('')
  const [review, setReview] = useState<{
    base: RulesSettings
    revision?: string
    plan: SetupPlan
  }>()
  const [revised, setRevised] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  const selected = useMemo(() => chooseDesktopPreset(settings, id), [settings, id])
  const entries = useMemo(() => desktopDomains(selected), [selected])
  const initial = desktopPolicyId(settings)
  const options =
    initial === 'custom'
      ? [{ id: 'custom', name: 'Custom policy' }, ...desktopPolicies]
      : desktopPolicies
  const existing = (settings.mustWork?.length ?? 0) + (settings.mustBlock?.length ?? 0)
  const plan = review?.plan
  const shown = revised && plan?.proposed ? plan.proposed : plan?.original
  const stale =
    review && (review.base !== settings || review.revision !== installed?.revision)
  const live =
    shown && installed && !stale
      ? compareDesktopRules(installed.domains, shown.entries)
      : null
  const canReview =
    live &&
    installed?.revision &&
    shown?.entries.length &&
    !!(live.added.length || live.removed.length)
  const ready = shown?.ready && !disabled && !stale
  const name = desktopPolicyName(selected)
  const scope = rulePack.categories
    .filter((c) => selected.enabledCategories[c.id])
    .map((c) => c.name)
    .join(' · ')
  function go(next: number) {
    setStep(next)
    setError('')
    if (next !== 2) setReview(undefined)
    requestAnimationFrame(() => {
      title.current?.focus({ preventScroll: true })
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
  }
  function prepare() {
    try {
      const candidate = planDesktopSetup(settings, id, lines)
      setReview({ base: settings, revision: installed?.revision, plan: candidate })
      setRevised(false)
      go(2)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Review your sites and try again.')
    }
  }
  function update(next: Lines) {
    setLines(next)
    setError('')
  }
  function commit(showInstallation: boolean) {
    if (ready && shown && (!showInstallation || canReview))
      save(shown.settings, showInstallation)
  }
  return (
    <section className="desktop-setup">
      <header className="setup-banner">
        <ol aria-label="Setup progress">
          {['Policy', 'Sites', 'Review'].map((text, i) => (
            <li
              key={text}
              aria-current={i === step ? 'step' : undefined}
              data-done={i < step}
            >
              <span>{i < step ? <Check size={13} /> : i + 1}</span>
              {text}
            </li>
          ))}
        </ol>
        <div>
          <FilePenLine size={15} />
          Draft only
        </div>
      </header>
      <div className="panel setup-card">
        <div className="setup-section" key={step}>
          <div className="setup-title">
            <h2 ref={title} tabIndex={-1}>
              {
                [
                  'Choose a starting point',
                  'Which sites matter to you?',
                  'Review ' + name,
                ][step]
              }
            </h2>
            <p>
              {step === 0
                ? 'Choose a policy for this computer. Your existing exceptions and site checks stay in place.'
                : step === 1
                  ? 'Add one address per line or choose an example. Aegis saves only hostnames and never visits the sites.'
                  : 'Desktop checks match exact hostnames, including listed www aliases. Expand a site to inspect its rule.'}
            </p>
          </div>
          {step === 0 && (
            <>
              <div
                role="group"
                aria-label="Choose a starting point"
                className="setup-goals"
              >
                {options.map((option) => (
                  <button
                    key={option.id}
                    aria-pressed={id === option.id}
                    onClick={() => setId(option.id)}
                  >
                    <span className="radio">
                      {id === option.id && <Check size={13} />}
                    </span>
                    <span>
                      <strong>{option.name}</strong>
                      {initial === option.id && <em>Current</em>}
                      <small>{goals[option.id]}</small>
                    </span>
                  </button>
                ))}
              </div>
              <div className="setup-selection" role="status">
                <SlidersHorizontal size={17} />
                <div>
                  <strong>
                    {entries.length} desktop entries ·{' '}
                    {selected.strictMode ? 'Strict mode on' : 'Strict mode off'}
                  </strong>
                  <p>{scope || 'No categories selected'}</p>
                </div>
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <div className="setup-presets">
                <strong>Add an example</strong>
                {examples.map((item) => (
                  <button
                    className="refresh"
                    key={item.name}
                    onClick={() => update(withExample(lines, item))}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
              <ServicePicker
                add={(kind, domains) =>
                  update({
                    ...lines,
                    [kind]: [...new Set([...lines[kind].split(/\r?\n/), ...domains])]
                      .filter(Boolean)
                      .join('\n'),
                  })
                }
              />
              <div className="setup-fields">
                {requirements.map((kind) => (
                  <label key={kind}>
                    {intentions[kind]}
                    <textarea
                      spellCheck={false}
                      autoComplete="off"
                      autoCapitalize="none"
                      rows={5}
                      value={lines[kind]}
                      onChange={(e) => update({ ...lines, [kind]: e.target.value })}
                      placeholder={
                        kind === 'mustWork' ? 'api.openai.com' : 'chatgpt.com'
                      }
                    />
                  </label>
                ))}
              </div>
              <div className="setup-limits">
                <p>{name} · Up to 100 checks including saved sites</p>
                <button className="review-button" onClick={() => update(blank)}>
                  Clear entries
                </button>
              </div>
              {!!existing && (
                <details className="setup-existing">
                  <summary>Your existing checks ({existing})</summary>
                  {requirements.map((kind) =>
                    (settings[kind] ?? []).map((host) => (
                      <p key={kind + host}>
                        {host} · {intentions[kind]}
                      </p>
                    )),
                  )}
                  <button className="review-button" onClick={manageChecks}>
                    Leave setup to manage checks <ArrowRight size={14} />
                  </button>
                </details>
              )}
              {error && (
                <p className="warning" role="alert">
                  <AlertTriangle size={17} />
                  {error}
                </p>
              )}
              <small>
                Site checks are optional. Leaving setup clears unsaved entries.
              </small>
            </>
          )}
          {step === 2 && plan && shown && (
            <>
              {stale && (
                <p className="warning" role="alert">
                  The draft or installed rules changed. Go back and review again.
                </p>
              )}
              <Results
                plan={plan}
                revised={revised}
                toggle={() => setRevised(!revised)}
                live={live}
              />
            </>
          )}
        </div>
        <footer>
          <div>
            {step !== 0 && (
              <button className="review-button" onClick={() => go(step - 1)}>
                <ArrowLeft size={14} />
                {step === 1 ? 'Change policy' : 'Edit sites'}
              </button>
            )}
            <button className="setup-cancel" onClick={cancel}>
              Cancel setup
            </button>
          </div>
          <div>
            {step === 0 && (
              <button className="primary" onClick={() => go(1)}>
                Choose sites <ArrowRight size={16} />
              </button>
            )}
            {step === 1 && (
              <button className="primary" onClick={prepare}>
                <ClipboardCheck size={16} />
                Review draft
              </button>
            )}
            {step === 2 && !!shown && (
              <>
                <button
                  className={canReview ? 'refresh' : 'primary'}
                  disabled={!ready}
                  onClick={() => commit(false)}
                >
                  {shown.changed ? 'Save draft' : 'Keep draft'}
                </button>
                {!!canReview && (
                  <button
                    className="primary"
                    disabled={!ready}
                    onClick={() => commit(true)}
                  >
                    <ShieldCheck size={16} />
                    {shown.changed
                      ? 'Save and review installation'
                      : 'Review installation'}
                  </button>
                )}
              </>
            )}
          </div>
        </footer>
      </div>
      <p className="setup-notice">
        <LockKeyhole size={13} />
        System changes require a separate review and administrator approval.
      </p>
    </section>
  )
}
