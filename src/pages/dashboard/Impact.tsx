import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Globe,
  Download,
  FileCheck2,
  Laptop,
  LockKeyhole,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react'
import { Link } from '../../components/Link'
import { canonicalHost, rulePack, toValidDomain } from '../../lib/blocklists'
import {
  catalog,
  compileImpact,
  impactReport,
  destinations,
  type Requirement,
} from '../../lib/impact'
import { policies } from '../../lib/policies'
import { createPolicyBackup, parsePolicyBackup } from '../../lib/policy-backup'
import { downloadText } from '../../lib/download'
import { useRules } from '../../lib/rules-context'
import type { RulesSettings } from '../../lib/rules-storage'
import './impact.css'

const intentions = { mustWork: 'Must keep working', mustBlock: 'Must block' }
const targets = ['browser', 'desktop'] as const
export function Impact({ initialHost = 'api.openai.com' }: { initialHost?: string }) {
  const rules = useRules()
  const [target, setTarget] = useState<(typeof targets)[number]>('browser')
  const [query, setQuery] = useState(initialHost)
  const [kind, setKind] = useState<Requirement>('mustWork')
  const [undo, setUndo] = useState<RulesSettings>()
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [all, setAll] = useState(false)
  const model = useMemo(() => compileImpact(rules), [rules])
  const host = canonicalHost(query)
  const current = host && model.trace(host, target)
  const checks = model.check(target)
  const unsupported =
    target === 'desktop'
      ? model.desktop.size > 2000
      : [rules.mustWork, rules.mustBlock, rules.allowDomains, rules.blockDomains].some(
          (list) => (list?.length ?? 0) > 500,
        )
  const conflicts = checks.filter((c) => c.verdict === 'conflict')
  const required = host && rules[kind]?.includes(host)
  const scope = toValidDomain(query)
  const canFix =
    current &&
    !!scope &&
    (kind === 'mustWork' ? current.blocked : !current.blocked && !current.exception)
  const report = useMemo(
    () => JSON.stringify(impactReport(rules, target), null, 2),
    [rules, target],
  )
  function select(value: string) {
    setQuery(value)
    setConfirm(false)
    setError('')
  }
  function update(settings: RulesSettings) {
    try {
      parsePolicyBackup(createPolicyBackup(settings))
      setUndo(JSON.parse(createPolicyBackup(rules)).settings)
      rules.replaceSettings(settings)
      setConfirm(false)
      setError('')
    } catch {
      setError('This policy exceeds the backup limits. Remove some entries and retry.')
    }
  }
  function propose() {
    if (!scope) return rules
    return kind === 'mustWork'
      ? {
          ...rules,
          allowDomains: [...rules.allowDomains, scope],
          blockDomains: rules.blockDomains.filter((h) => h !== scope),
        }
      : { ...rules, blockDomains: [...rules.blockDomains, scope] }
  }
  const preview = confirm && canFix ? compileImpact(propose()) : null
  const affected =
    preview &&
    [
      ...new Set([
        ...catalog.map((c) => c.host),
        ...checks.map((c) => c.host),
        ...rules.allowDomains,
        ...rules.blockDomains,
        ...model.desktop,
        ...preview.desktop,
        ...(host ? [host] : []),
      ]),
    ].filter((name) =>
      targets.some((t) => model.trace(name, t).blocked !== preview.trace(name, t).blocked),
    )
  function download() {
    const raw = createPolicyBackup(rules)
    try {
      parsePolicyBackup(raw)
      downloadText('aegis-policy.json', raw)
    } catch {
      setError('Reduce your exceptions before downloading this policy.')
    }
  }
  return (
    <>
      <header className="topbar overview-heading">
        <div>
          <h1>Impact review</h1>
          <p className="topbar-copy">
            See which tools a change could affect before you install it.
          </p>
        </div>
        <Link className="secondary-button" to="/app/protection">
          Edit policy <ArrowRight size={15} />
        </Link>
      </header>
      <div className="impact">
        <section className="impact-band" aria-label="Policy overview">
          <label>
            Policy preset
            <select
              value={rules.activePolicyId}
              onChange={(e) => {
                setUndo(JSON.parse(createPolicyBackup(rules)).settings)
                rules.applyPolicy(e.target.value)
                setConfirm(false)
              }}
            >
              {rules.activePolicyId === 'custom' && (
                <option value="custom" disabled>
                  Custom policy
                </option>
              )}
              {policies.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <div>
            <strong>{model.differences.length}</strong>Target differences
          </div>
          <div>
            <strong>{checks.length}</strong>
            {checks.length === 1 ? 'Requirement' : 'Requirements'}
          </div>
          <div aria-live="polite">
            <strong>{conflicts.length}</strong>
            {target === 'browser' ? 'Browser' : 'Desktop'}{' '}
            {conflicts.length === 1 ? 'conflict' : 'conflicts'}
          </div>
        </section>
        <div className="impact-layout">
          <section className="review-card">
            <h2>Check a website</h2>
            <p>Paste a URL or enter a hostname. This check runs on your device.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (host && !required) update({ ...rules, [kind]: [...(rules[kind] ?? []), host] })
              }}
            >
              <input
                aria-label="Website to review"
                type="text"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck="false"
                value={query}
                onChange={(e) => select(e.target.value)}
                maxLength={2048}
                placeholder="api.openai.com"
              />
              <div className="impact-line">
                <select
                  aria-label="Required outcome"
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value as Requirement)
                    setConfirm(false)
                  }}
                >
                  <option value="mustWork">Must keep working</option>
                  <option value="mustBlock">Must block</option>
                </select>
                <button className="secondary-button" disabled={!host || !!required}>
                  <Plus size={15} />
                  {required ? 'Added' : 'Add check'}
                </button>
              </div>
            </form>
            {current ? (
              <>
                <div className="outcomes" role="group" aria-label="Review target">
                  {targets.map((t) => {
                    const trace = model.trace(current.host, t)
                    const Icon = t === 'browser' ? Globe : Laptop
                    return (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={t === target}
                        onClick={() => {
                          setTarget(t)
                          setConfirm(false)
                        }}
                      >
                        <span>
                          <Icon size={17} />
                          {t === 'browser' ? 'Browser' : 'Desktop'}
                        </span>
                        <strong>{trace.blocked ? 'Would block' : 'No Aegis block'}</strong>
                      </button>
                    )
                  })}
                </div>
                <div aria-live="polite" className="impact-trace">
                  <strong>{current.host}</strong>
                  <p>
                    {current.reason}
                    {current.source && ' · ' + current.source}
                  </p>
                  {current.id && (
                    <small>
                      Rule {current.id} · {current.risk} breakage risk
                    </small>
                  )}
                  <p>{destinations[target]}</p>
                  {target === 'browser' && model.desktop.has(current.host) && (
                    <p>
                      <b>Desktop also lists this name.</b> A browser exception cannot lift an
                      installed system block.
                    </p>
                  )}
                </div>
                {!scope && (
                  <p>
                    You can check this exact name. To change a rule, enter the domain you want
                    the rule to cover without repeated www prefixes.
                  </p>
                )}
                {canFix && !confirm && (
                  <button className="secondary-button" onClick={() => setConfirm(true)}>
                    Review {kind === 'mustWork' ? 'allow exception' : 'custom block'}{' '}
                    <ArrowRight size={15} />
                  </button>
                )}
                {current.exception && kind === 'mustBlock' && (
                  <p>
                    Remove the allow exception for {current.exception} in{' '}
                    <Link to="/app/blocklists">Exports</Link> before blocking this site.
                  </p>
                )}
                {preview && (
                  <div className="impact-confirm">
                    <h3>
                      {kind === 'mustWork' ? 'Allow' : 'Block'} {scope}?
                    </h3>
                    <p>
                      In Chromium this includes every subdomain. Desktop rules use exact entries and
                      www aliases. This edits your draft on both targets.
                    </p>
                    <details>
                      <summary>Changed hostnames and aliases ({affected?.length})</summary>
                      {affected?.map((name) => (
                        <p key={name}>
                          {name} ·{' '}
                          {targets
                            .filter(
                              (t) =>
                                model.trace(name, t).blocked !== preview.trace(name, t).blocked,
                            )
                            .map(
                              (t) =>
                                t +
                                (preview.trace(name, t).blocked
                                  ? ' will block'
                                  : ' will stop blocking'),
                            )
                            .join(' · ')}
                        </p>
                      ))}
                    </details>
                    <p>
                      Remaining {target} conflicts ·{' '}
                      {preview.check(target).filter((c) => c.verdict === 'conflict').length}
                    </p>
                    <div className="impact-line">
                      <button className="primary-button" onClick={() => update(propose())}>
                        Approve change
                      </button>
                      <button className="secondary-button" onClick={() => setConfirm(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p role="status">Enter a valid hostname or HTTP(S) URL without credentials.</p>
            )}
            {error && <p role="alert">{error}</p>}
          </section>
          <section className="review-card">
            <div className="impact-line">
              <h2>Your checks</h2>
              {undo && (
                <button
                  className="impact-text"
                  onClick={() => {
                    rules.replaceSettings(undo)
                    setUndo(undefined)
                    setConfirm(false)
                    setError('')
                  }}
                >
                  <RotateCcw size={14} /> Undo edit
                </button>
              )}
            </div>
            {!checks.length && (
              <p>
                Add a requirement to catch conflicts as you edit. Checks never grant permission on
                their own.
              </p>
            )}
            <div className="impact-scroll">
              {checks.map((c) => (
                <div key={c.kind + c.host} className="check-row">
                  <button
                    onClick={() => {
                      select(c.host)
                      setKind(c.kind)
                    }}
                  >
                    <strong>{c.host}</strong>
                    <small data-warning={c.verdict !== 'pass'}>
                      {intentions[c.kind]} · {c.verdict === 'pass' ? 'Predicted match' : 'Conflict'}
                    </small>
                  </button>
                  <button
                    aria-label={'Remove ' + intentions[c.kind] + ' for ' + c.host}
                    onClick={() =>
                      update({ ...rules, [c.kind]: rules[c.kind]?.filter((h) => h !== c.host) })
                    }
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
            <hr />
            <div className="impact-line">
              <h2>{all ? 'All websites' : 'Target differences'}</h2>
              <button className="impact-text" onClick={() => setAll(!all)}>
                {all ? 'Differences only' : 'All ' + catalog.length}
              </button>
            </div>
            <p>Choose a name to trace the rule behind it.</p>
            <div className="impact-scroll">
              {!all && !model.differences.length && (
                <p>Both targets agree for all {catalog.length} catalog names.</p>
              )}
              {(all ? catalog : model.differences).map((c) => (
                <button
                  className="trace-row"
                  aria-pressed={c.host === host}
                  key={c.id}
                  onClick={() => select(c.host)}
                >
                  <span>
                    {c.host}
                    <small>{c.service}</small>
                  </span>
                  <ArrowRight size={15} />
                </button>
              ))}
            </div>
          </section>
        </div>
        <section className="review-card impact-finish">
          <div>
            <h2>
              <FileCheck2 size={19} /> Take this policy with you
            </h2>
            <p>
              Pack {rulePack.version} · Local preview only. Other installed layers are unknown. A
              hostname cannot distinguish accounts or paths.
            </p>
            <p>
              {unsupported
                ? target === 'desktop'
                  ? 'Desktop supports up to 2,000 exact entries including aliases.'
                  : 'The extension supports up to 500 names in each list. Shorten the lists before transferring.'
                : conflicts.length
                  ? 'Resolve the selected target’s conflicts before preparing a transfer.'
                  : 'The file includes exceptions and checks. Use the matching app to review and apply it.'}
            </p>
          </div>
          <button
            className="primary-button"
            disabled={unsupported || conflicts.length > 0}
            onClick={download}
          >
            <Download size={16} /> Download policy
          </button>
        </section>
        <details className="review-card">
          <summary>
            <LockKeyhole size={16} /> Preview private report
          </summary>
          <p>
            Only counts and numbered predictions are included. No URLs, names or exceptions leave
            this page.
          </p>
          <pre>{report}</pre>
          <button
            className="secondary-button"
            onClick={() => downloadText('aegis-preview.json', report)}
          >
            Download report
          </button>
        </details>
      </div>
    </>
  )
}
