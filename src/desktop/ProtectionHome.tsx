import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  BookMarked,
  ChevronRight,
  CirclePower,
  Layers,
  LoaderCircle,
  Search,
  ShieldCheck,
  ShieldMinus,
  ShieldQuestion,
} from 'lucide-react'
import { rulePack } from '../lib/blocklists'
import type { compileImpact } from '../lib/impact'
import { batchLimit, type Installation } from './desktop-health'
import {
  checkDesktopDomain,
  desktopPolicyName,
  type compareDesktopRules,
} from './desktop-rules'
import type { Choice, History } from './draft-switch'
import { CompareDraft, DraftSwitch } from './DraftSwitch'
import { nextStep, suggestedDraft } from './protection-home'
import type { DesktopStatus } from './types'

type Impact = ReturnType<typeof compileImpact>
type Props = {
  history: History
  status: DesktopStatus | null
  statusTitle: string
  at?: Date
  busy: boolean
  reading: boolean
  installation: Installation
  impact: Impact
  changes: ReturnType<typeof compareDesktopRules> | null
  checks: number
  conflicts: number
  installedConflicts: number | null
  canApply: boolean
  canRepair: boolean
  navigate: (
    to: 'diagnostics' | 'guided' | 'checks' | 'library' | 'inspect' | 'spaces',
    withSites?: boolean,
    sites?: string[],
  ) => void
  review: (action: 'apply' | 'repair' | 'disable') => void
  refresh: () => void
  customize: () => void
  change: (choice: Choice) => void
  forget: () => void
}

const categories = rulePack.categories.map(({ id, name, services }) => ({
  id,
  name,
  hosts: [...new Set(services.flatMap((service) => service.domains))],
}))

function WebsiteCheck({
  status,
  busy,
  impact,
  inspect,
}: Pick<Props, 'status' | 'busy' | 'impact'> & {
  inspect: (names: string[]) => void
}) {
  const [query, setQuery] = useState('chatgpt.com')
  const result = checkDesktopDomain(query, status?.domains ?? [])
  const browser = result.valid ? impact.trace(result.domain, 'browser') : null
  return (
    <section className="panel site-lookup">
      <header>
        <h2>Check a website</h2>
        <button
          className="review-button"
          onClick={() => inspect(result.valid ? [result.domain] : [])}
        >
          Inspect sites <ArrowRight size={14} />
        </button>
      </header>
      <label className="search-box">
        <Search size={16} />
        <input
          type="search"
          aria-label="Website to check"
          autoComplete="off"
          spellCheck={false}
          value={query}
          maxLength={2048}
          onChange={(event) => setQuery(event.target.value)}
          onBlur={() => {
            if (result.valid) setQuery(result.domain)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && result.valid)
              inspect([result.domain])
          }}
          placeholder="example.com"
        />
      </label>
      <div role="status">
        {result.valid ? (
          <div className="site-verdicts">
            <span>
              Installed
              <strong>
                {busy
                  ? 'Reading…'
                  : !status
                    ? 'Unknown'
                    : result.blocked
                      ? 'Block'
                      : 'No entry'}
              </strong>
            </span>
            <span>
              Desktop draft
              <strong>{impact.desktop.has(result.domain) ? 'Block' : 'No entry'}</strong>
            </span>
            <span>
              Browser draft
              <strong>
                {browser?.blocked ? 'Block' : browser?.exception ? 'Allow' : 'No rule'}
              </strong>
            </span>
          </div>
        ) : (
          <p>Enter a valid website address.</p>
        )}
      </div>
      <small>Local Aegis rules only. No website is visited.</small>
    </section>
  )
}

export function ProtectionHome({
  history,
  status,
  statusTitle,
  at,
  busy,
  reading,
  installation,
  impact,
  changes,
  checks,
  conflicts,
  installedConflicts,
  canApply,
  canRepair,
  navigate,
  review,
  refresh,
  customize,
  change,
  forget,
}: Props) {
  const [reviewFix, setReviewFix] = useState(false)
  const fixes = useMemo(
    () => (conflicts ? suggestedDraft(history.present) : null),
    [conflicts, history.present],
  )
  const enabled = !!status?.enabled
  const pending = !!(changes?.added.length || changes?.removed.length)
  const { action, label, description } = nextStep({
    installation,
    enabled,
    canRepair,
    pending,
    entries: impact.desktop.size,
    canFix: !!fixes,
    checks,
    conflicts,
    installedConflicts,
  })
  const handlers = {
    check: refresh,
    fix: () => setReviewFix(true),
    inspect: () => {
      const sites = [
        ...new Set([
          ...(history.present.mustWork ?? []),
          ...(history.present.mustBlock ?? []),
        ]),
      ]
      if (sites.length > batchLimit) navigate('diagnostics')
      else navigate('inspect', false, sites)
    },
    repair: () => review('repair'),
    diagnostics: () => navigate('diagnostics'),
    checks: () => navigate('checks'),
    customize,
    guide: () => navigate('guided'),
    apply: () => review('apply'),
  }
  const inspect = (names: string[]) => navigate('inspect', false, names)
  const Icon = busy
    ? LoaderCircle
    : !status
      ? ShieldQuestion
      : installation.repair
        ? AlertTriangle
        : enabled
          ? ShieldCheck
          : ShieldMinus
  return (
    <div className="protection-home">
      <section
        className="home-hero"
        data-state={installation.repair ? 'changed' : enabled ? 'on' : 'idle'}
        aria-label="Protection status"
      >
        <div className="home-contents">
          <div>
            <div className="home-last">
              <Icon size={17} className={busy ? 'spin' : ''} />
              {status && at
                ? (status.demo ? 'Simulated' : 'Checked') + ' · ' + at.toLocaleTimeString()
                : 'Desktop protection'}
            </div>
            <div aria-live="polite">
              <h2>{statusTitle}</h2>
              <p>
                {busy
                  ? reading
                    ? 'Reading installed rules.'
                    : 'Waiting for administrator approval.'
                  : description}
              </p>
            </div>
          </div>
          <div className="home-actions">
            <button
              className="primary"
              disabled={busy || (action === 'apply' && !canApply)}
              onClick={handlers[action]}
            >
              {action === 'inspect' && checks > batchLimit ? 'Review saved checks' : label}{' '}
              <ChevronRight size={15} />
            </button>
            {enabled ? (
              <button className="subtle" disabled={busy} onClick={() => review('disable')}>
                <CirclePower size={14} /> Turn off protection
              </button>
            ) : action === 'guide' ? (
              <button className="subtle" disabled={!canApply} onClick={handlers.apply}>
                Turn protection on
              </button>
            ) : (
              status && (
                <button className="subtle" disabled={busy} onClick={handlers.guide}>
                  Set up step by step
                </button>
              )
            )}
          </div>
        </div>
        <div className="home-stats">
          <button onClick={handlers.diagnostics}>
            <small>Installed entries</small>
            <strong>{status?.domains.length ?? '—'}</strong>
            <span>
              {installedConflicts
                ? installedConflicts +
                  (installedConflicts === 1 ? ' conflict' : ' conflicts')
                : 'Diagnostics'}{' '}
              <ChevronRight size={13} />
            </span>
          </button>
          <button disabled={!changes || busy} onClick={handlers.apply}>
            <small>Draft entries</small>
            <strong>{impact.desktop.size}</strong>
            <span>
              {!changes
                ? 'Status unknown'
                : pending
                  ? '+' + changes.added.length + ' / −' + changes.removed.length
                  : 'View names'}{' '}
              <ChevronRight size={13} />
            </span>
          </button>
          <button onClick={handlers.checks}>
            <small>Draft checks</small>
            <strong>{checks ? checks - conflicts + '/' + checks : '0'}</strong>
            <span>
              {!checks ? 'Add checks' : conflicts ? 'Review' : 'Passed'}{' '}
              <ChevronRight size={13} />
            </span>
          </button>
        </div>
      </section>
      {!enabled && status && (
        <button className="space-entry" onClick={() => navigate('spaces')}>
          <Layers size={19} />
          <span>
            <strong>Already planned a Space?</strong> Preview the week and copy a policy to this computer.
          </span>
          <ArrowRight size={17} />
        </button>
      )}
      {reviewFix && fixes && (
        <CompareDraft
          current={history.present}
          choice={{ id: 'fix', label: 'Proposed exceptions', settings: fixes }}
          disabled={busy}
          close={() => setReviewFix(false)}
          accept={() => {
            setReviewFix(false)
            change({ id: 'fix', label: 'Proposed exceptions', settings: fixes })
          }}
        />
      )}
      <div className="home-content">
        <DraftSwitch
          history={history}
          busy={busy}
          change={change}
          forget={forget}
          library={() => navigate('library')}
          customize={customize}
        />
        <div className="home-tools">
          <section className="panel draft-summary">
            <header>
              <h2>Current draft</h2>
              <button className="review-button" onClick={() => navigate('library')}>
                <BookMarked size={15} /> Save or switch
              </button>
            </header>
            <strong>{desktopPolicyName(history.present)}</strong>
            <p>Blocked catalog names · Select to inspect</p>
            <div className="category-bars">
              {categories.map(({ id, name, hosts }) => {
                const n = hosts.filter((host) => impact.desktop.has(host)).length
                return (
                  <button
                    key={id}
                    aria-label={'Inspect ' + name + ' sites'}
                    aria-description={
                      n +
                      ' of ' +
                      hosts.length +
                      ' catalog names blocked in the desktop draft'
                    }
                    onClick={() => inspect(hosts.slice(0, batchLimit))}
                  >
                    <span>
                      {name}
                      {hosts.length > batchLimit && ' (inspect first ' + batchLimit + ')'}
                    </span>
                    <span className="category-track" aria-hidden="true">
                      <span style={{ width: (n / hosts.length) * 100 + '%' }} />
                    </span>
                    <span>
                      {n}/{hosts.length}
                    </span>
                    <ChevronRight size={13} />
                  </button>
                )
              })}
            </div>
          </section>
          <WebsiteCheck status={status} busy={busy} impact={impact} inspect={inspect} />
        </div>
      </div>
    </div>
  )
}
