import { useMemo, useState } from 'react'
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  Code2,
  Globe2,
  Info,
  Radar,
  Search,
  ShieldQuestion,
  SlidersHorizontal,
  Sparkles,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react'
import { rulePack, toValidDomain, type BreakageRisk } from '../../lib/blocklists'
import { breakageLabels, explainDomain } from '../../lib/explain'
import { CUSTOM_POLICY_ID, policies } from '../../lib/policies'
import { useRules } from '../../lib/rules-context'
import { diagnoseDomains } from '../../lib/domain-diagnostics'
import { Link } from '../../components/Link'
import './policy-workspace.css'

const categoryIcons: Record<string, typeof Sparkles> = {
  chat: Sparkles,
  search: Search,
  coding: Code2,
  creative: Radar,
  api: Globe2,
}

const riskClass: Record<BreakageRisk, string> = {
  low: 'risk-low',
  medium: 'risk-medium',
  high: 'risk-high',
}

export function Protection() {
  const {
    enabledCategories,
    strictMode,
    activeDomains,
    activeServiceCount,
    activePolicyId,
    allowDomains,
    blockDomains,
    toggleCategory,
    setStrictMode,
    applyPolicy,
    addException,
  } = useRules()
  const [testUrl, setTestUrl] = useState('claude.ai')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [serviceSearch, setServiceSearch] = useState('')
  const validTestDomain = toValidDomain(testUrl)
  const search = serviceSearch.trim().toLowerCase()

  const explanation = useMemo(
    () => explainDomain(testUrl, strictMode, { allow: allowDomains, block: blockDomains }, enabledCategories),
    [strictMode, testUrl, allowDomains, blockDomains, enabledCategories],
  )
  const activePolicy = policies.find((policy) => policy.id === activePolicyId)

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Choose your AI policy</h1>
          <p className="topbar-copy">
            Pick the boundary that matches the moment — or fine-tune categories below. Every export
            you download follows this policy.
          </p>
        </div>
        <button className="strict-chip" type="button" aria-pressed={strictMode} onClick={() => setStrictMode(!strictMode)}>
          <SlidersHorizontal size={16} />
          Strict mode {strictMode ? 'on' : 'off'}
        </button>
      </header>

      <div className="policy-scope-note">
        <Info size={18} aria-hidden="true" />
        <p>These are your <strong>export settings</strong>. Download and install the updated rules to apply changes.
          The browser extension has its own controls. <Link to="/app">View setup guide</Link></p>
      </div>

      <section className="panel policy-panel" aria-label="Policy modes">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Modes</p>
            <h2>Choose a value, not a domain list</h2>
          </div>
          <span className={`policy-status ${activePolicyId === CUSTOM_POLICY_ID ? 'custom' : ''}`}>
            {activePolicy ? activePolicy.name : 'Custom policy'}
          </span>
        </div>

        <div className="policy-grid">
          {policies.map((policy) => {
            const selected = policy.id === activePolicyId
            return (
              <button
                key={policy.id}
                type="button"
                className={`policy-card ${selected ? 'selected' : ''}`}
                onClick={() => applyPolicy(policy.id)}
                aria-pressed={selected}
              >
                <span className="policy-space">{policy.space}</span>
                <strong>{policy.name}</strong>
                <small>{policy.tagline}</small>
                <span className="policy-recommended">{policy.recommendedFor}</span>
              </button>
            )
          })}
        </div>
        {activePolicyId === CUSTOM_POLICY_ID && (
          <p className="policy-custom-note">
            <Info size={14} />
            You&apos;ve tuned categories by hand — this is a custom policy. Pick a mode above to reset.
          </p>
        )}
      </section>

      <section className="summary-grid">
        <article className="status-card protection-card">
          <div className="status-row">
            <div className="status-orb" aria-hidden="true">
              <CheckCircle2 size={24} />
            </div>
            <div>
              <p className="eyebrow">Configured to block</p>
              <h2>{activeDomains.length} domains</h2>
            </div>
          </div>
          <div className="coverage-bars" aria-label="Coverage by category">
            {rulePack.categories.map((category) => (
              <span
                key={category.id}
                style={{
                  backgroundColor: enabledCategories[category.id] ? category.color : '#d8dde2',
                  flexGrow: enabledCategories[category.id] ? 2 : 0.7,
                }}
              />
            ))}
          </div>
        </article>

        <article className="status-card compact">
          <p className="eyebrow">Services</p>
          <h2>{activeServiceCount}</h2>
          <p>Services selected in the pack</p>
        </article>

        <article className="status-card compact">
          <p className="eyebrow">Strict mode</p>
          <h2>{strictMode ? 'On' : 'Off'}</h2>
          <p>{strictMode ? 'Broader providers included' : 'Adds broader providers'}</p>
        </article>
      </section>

      <section className="content-grid protection-grid">
        <section className="panel" aria-label="Categories">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Fine-tune</p>
              <h2>Categories</h2>
            </div>
          </div>

          <label className="policy-search">
            <Search size={17} aria-hidden="true" />
            <span className="sr-only">Search services and domains</span>
            <input type="search" value={serviceSearch} onChange={(event) => setServiceSearch(event.target.value)} placeholder="Find a service or domain…" />
          </label>
          {search && !rulePack.categories.some((category) => category.services.some((service) =>
            [category.name, service.name, ...service.domains].some((value) => value.toLowerCase().includes(search)),
          )) && <p className="policy-empty">No services match “{serviceSearch}”. Check a domain in the tester or add a custom block in Blocklists.</p>}
          <div className="category-list">
            {rulePack.categories.map((category) => {
              const Icon = categoryIcons[category.id] ?? Ban
              const enabled = enabledCategories[category.id]
              const services = category.services.filter((service) =>
                !search || [category.name, service.name, ...service.domains].some((value) => value.toLowerCase().includes(search)),
              )
              if (search && services.length === 0) return null
              const categoryDomainCount = category.services.reduce((total, service) => total + service.domains.length, 0)
              const isExpanded = Boolean(search) || expanded === category.id

              return (
                <div key={category.id} className={`category-block ${enabled ? 'enabled' : ''}`}>
                  <div className="category-row-line">
                    <button
                      className={`category-row ${enabled ? 'enabled' : ''}`}
                      type="button"
                      onClick={() => toggleCategory(category.id)}
                      aria-pressed={enabled}
                    >
                      <span className="category-icon" style={{ color: category.color }}>
                        <Icon size={21} />
                      </span>
                      <span className="category-copy">
                        <strong>{category.name}</strong>
                        <span>
                          {category.services.length} services · {categoryDomainCount} domains
                          {search && ` · ${services.length} matching`}
                        </span>
                      </span>
                      <span className="row-switch" aria-hidden="true">
                        {enabled ? <ToggleRight size={34} /> : <ToggleLeft size={34} />}
                      </span>
                    </button>
                    <button
                      className={`expand-chip ${isExpanded ? 'open' : ''}`}
                      type="button"
                      disabled={Boolean(search)}
                      onClick={() => setExpanded(isExpanded ? null : category.id)}
                      aria-expanded={isExpanded}
                      aria-label={search ? `Matching services in ${category.name} are expanded` : `${isExpanded ? 'Hide' : 'Show'} services in ${category.name}`}
                      aria-controls={`category-services-${category.id}`}
                    >
                      <ChevronDown size={16} />
                    </button>
                  </div>

                  {isExpanded && (
                    <ul id={`category-services-${category.id}`} className="service-rows" aria-label={`${category.name} services`}>
                      {services.map((service) => (
                        <li key={service.name} className="service-row">
                          <span className="service-name">{service.name}</span>
                          <span className="service-meta">
                            <span className={`risk-badge ${riskClass[service.breakageRisk]}`} title={breakageLabels[service.breakageRisk]}>
                              {service.breakageRisk}
                            </span>
                            {service.strictOnly && <span className="strict-badge">strict only</span>}
                          </span>
                          <span className="service-domain-list">{service.domains.join(' · ')}</span>
                          <span className="service-note">{service.strictOnly && !strictMode ? 'Excluded while strict mode is off. ' : ''}Verified {service.verified}</span>
                          {service.note && <span className="service-note">{service.note}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        </section>

        <section className="panel tester-panel" aria-label="Rule tester">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Why is it blocked?</p>
              <h2>Explain any domain</h2>
            </div>
            <ShieldQuestion size={20} />
          </div>
          <label className="tester-input">
            <span>URL or domain</span>
            <input value={testUrl} onChange={(event) => setTestUrl(event.target.value)} placeholder="chatgpt.com" />
          </label>

          {!validTestDomain ? (
            <div className="policy-empty" role="status">{testUrl.trim() ? 'Enter a valid domain or URL, such as chatgpt.com.' : 'Enter a domain to see how your policy treats it.'}</div>
          ) : <div className={`explain-result explain-${explanation.status}`} aria-live="polite">
            <strong>
              {explanation.status === 'blocked' && 'Blocked'}
              {explanation.status === 'strict-only' && 'Allowed (strict mode off)'}
              {explanation.status === 'allowed' && (explanation.owner || allowDomains.some((domain) => validTestDomain === domain || validTestDomain.endsWith(`.${domain}`)) ? 'Allowed by this policy' : 'Not blocked by this policy')}
            </strong>
            <p>{explanation.reason}</p>
            {explanation.owner && (
              <div className="explain-tags">
                <span className={`risk-badge ${riskClass[explanation.owner.breakageRisk]}`}>
                  {breakageLabels[explanation.owner.breakageRisk]}
                </span>
                {explanation.owner.strictOnly && <span className="strict-badge">strict only</span>}
                {explanation.matchType === 'parent' && <span className="match-badge">parent-domain match</span>}
              </div>
            )}
            {explanation.owner?.note && <p className="explain-note">{explanation.owner.note}</p>}
          </div>}
          {validTestDomain && <div className="button-row policy-tester-actions">
            <button className="secondary-button" type="button" disabled={allowDomains.includes(validTestDomain)} onClick={() => addException('allow', validTestDomain)}>Always allow this domain</button>
            <Link to="/app/blocklists" className="inline-link">Manage exceptions</Link>
          </div>}
          <p className="tester-note">A policy simulation, not a live network test. Unknown domains may still host AI services.</p>
        </section>
      </section>
      <BatchDiagnostics />
    </>
  )
}

function BatchDiagnostics() {
  const settings = useRules()
  const [input, setInput] = useState('')
  const { results, omitted } = diagnoseDomains(input, settings)
  const blocked = results.filter((result) => result.explanation?.status === 'blocked').length
  const invalid = results.filter((result) => !result.domain).length
  return (
    <section className="panel batch-diagnostics" aria-label="Batch domain tester">
      <div className="panel-heading">
        <div><p className="eyebrow">Check before you export</p><h2>Test a list of domains</h2></div>
        <Radar size={20} />
      </div>
      <p className="format-hint">Paste up to 100 domains or URLs, separated by new lines or commas. Results include your category choices and exceptions.</p>
      <label className="sr-only" htmlFor="batch-domains">Domains to test</label>
      <textarea id="batch-domains" rows={4} maxLength={30000} value={input} onChange={(event) => setInput(event.target.value)} placeholder={'chatgpt.com\nhttps://github.com/features/copilot\nexample.com'} spellCheck={false} />
      {results.length > 0 && <>
        <p className="batch-summary" role="status">{blocked} blocked · {results.length - blocked - invalid} not blocked · {invalid} invalid{omitted > 0 ? ` · ${omitted} over the 100-domain limit` : ''}</p>
        <ul className="diagnostic-results">
          {results.map((result) => <li key={result.input}>
            <div><code>{result.domain ?? result.input}</code><span className={`diagnostic-status ${!result.domain ? 'invalid' : result.explanation?.status === 'blocked' ? 'blocked' : 'allowed'}`}>{!result.domain ? 'Invalid input' : result.explanation?.status === 'blocked' ? 'Blocked' : 'Not blocked'}</span></div>
            <p>{result.explanation?.reason ?? 'Enter a valid domain or URL. This entry was not tested.'}</p>
          </li>)}
        </ul>
      </>}
    </section>
  )
}
