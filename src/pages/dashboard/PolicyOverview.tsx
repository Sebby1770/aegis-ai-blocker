import { useMemo, useState } from 'react'
import { ArrowUpRight, BookmarkPlus, Check, ChevronDown, Search, ShieldCheck } from 'lucide-react'
import { Link } from '../../components/Link'
import { rulePack, toValidDomain } from '../../lib/blocklists'
import { explainDomain } from '../../lib/explain'
import { policies } from '../../lib/policies'
import { useRules } from '../../lib/rules-context'
import './overview.css'
import { compileImpact } from '../../lib/impact'
import './impact.css'

export function PolicyOverview() {
  const rules = useRules()
  const model = useMemo(() => compileImpact(rules), [rules])
  const conflicts = model.check('browser').filter((c) => c.verdict === 'conflict').length
  const [query, setQuery] = useState('chatgpt.com')
  const categoryCount = Object.values(rules.enabledCategories).filter(Boolean).length
  const current = policies.find((policy) => policy.id === rules.activePolicyId)
  const domain = toValidDomain(query)
  const result =
    domain &&
    explainDomain(
      domain,
      rules.strictMode,
      {
        allow: rules.allowDomains,
        block: rules.blockDomains,
      },
      rules.enabledCategories,
    )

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
            <p>{current?.tagline ?? 'Your own mix of categories and rules.'}</p>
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
          <Link to="/app/library">
            <BookmarkPlus size={16} />
            Save this policy
            <ArrowUpRight size={15} />
          </Link>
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
      <section className="impact-summary" data-warning={conflicts > 0}>
        <div>
          <strong>
            {conflicts
              ? conflicts + (conflicts === 1 ? ' browser conflict' : ' browser conflicts')
              : 'Check the impact before installing'}
          </strong>
          <p>
            {model.differences.length} catalog names differ between browser and desktop. Add checks
            for tools you rely on.
          </p>
        </div>
        <Link className="secondary-button" to="/app/impact">
          Review impact <ArrowUpRight size={15} />
        </Link>
      </section>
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
              onChange={(event) => setQuery(event.target.value)}
              placeholder="example.com"
              maxLength={2048}
            />
          </div>
        </div>
        <div aria-live="polite">
          {result ? (
            <>
              <strong data-blocked={result.status === 'blocked'}>
                {result.status === 'blocked' ? 'Would block' : 'Would allow'}
              </strong>
              <p>{result.reason}</p>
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
