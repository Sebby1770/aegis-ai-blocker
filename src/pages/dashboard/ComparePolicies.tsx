import { useState, useMemo, useRef } from 'react'
import { ArrowRight, FileUp, Search } from 'lucide-react'
import { useRules } from '../../lib/rules-context'
import { policies } from '../../lib/policies'
import { comparePolicies, examples, rankPlans, withExample } from '../../lib/planner'
import { defaultSettings } from '../../lib/rules-storage'
import { intentions } from '../../lib/guided-setup'
import { exportLabels } from '../../lib/blocklists'
import { comparePolicy } from '../../lib/compare-policy'
import {
  MAX_BACKUP_BYTES,
  parsePolicyBackup,
  createPolicyBackup,
  type PolicyImport,
} from '../../lib/policy-backup'
import { appLabel } from '../../lib/device-checks'

function policyName(id: string) {
  return policies.find((p) => p.id === id)?.name ?? 'Custom policy'
}
const outcome = (value?: boolean) => (value === undefined ? 'Unchanged' : value ? 'Block' : 'Allow')
export function ComparePolicies() {
  const rules = useRules()
  const key = useMemo(() => createPolicyBackup(rules, new Date(0)), [rules])
  const [review, setReview] = useState<{ file: PolicyImport; key: string; example?: string }>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const sequence = useRef(0)
  const result = useMemo(() => {
    if (!review || key !== review.key) return
    try {
      return comparePolicy(rules, review.file.settings)
    } catch (err) {
      return err instanceof Error ? err.message : 'This policy could not be compared.'
    }
  }, [rules, key, review])
  function previewExample(example: (typeof examples)[number]) {
    const lines = withExample({ mustWork: '', mustBlock: '' }, example)
    const [candidate] = rankPlans(comparePolicies(defaultSettings(), lines), 'exceptions')
    if (!candidate?.ready) {
      setStatus('No preset meets these goals in this catalog. Try the planner.')
      return
    }
    setQuery('')
    setFilter('all')
    setStatus('')
    setReview({
      file: parsePolicyBackup(createPolicyBackup(candidate.settings)),
      key,
      example: example.name,
    })
  }
  async function open(file: File) {
    const id = ++sequence.current
    setBusy(true)
    setStatus('')
    setReview(undefined)
    setFilter('all')
    setQuery('')
    try {
      if (file.size > MAX_BACKUP_BYTES) throw Error('Choose an Aegis policy of 256 KB or less.')
      const parsed = parsePolicyBackup(await file.text())
      if (sequence.current === id) setReview({ file: parsed, key })
    } catch (e) {
      if (sequence.current === id)
        setStatus(e instanceof Error ? e.message : 'Could not read this file.')
    } finally {
      if (sequence.current === id) setBusy(false)
    }
  }
  const plan = typeof result === 'object' ? result : undefined
  const visible = plan?.rows.filter(
    (r) =>
      (filter === 'all' ||
        (filter === 'risk' && r.risk === 'high') ||
        ((filter === 'block' || filter === 'allow') &&
          [r.browser, r.desktop].includes(filter === 'block'))) &&
      (r.host + ' ' + (r.service ?? '')).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const changesAllowed = plan?.changed && plan.plans.every((p) => p.ready)
  return (
    <>
      <section className="dc-panel dc-row dc-compare-head">
        <div>
          <h2>Review a policy file</h2>
          <p>
            Compare another setup with your current draft. Your site checks carry over. Only
            approval updates the draft.
          </p>
        </div>
        <input
          ref={input}
          type="file"
          aria-label="Policy to compare"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void open(file)
          }}
        />
        <button
          className="secondary-button"
          disabled={busy}
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const f = e.dataTransfer.files[0]
            if (f) void open(f)
          }}
        >
          <FileUp size={16} />
          {busy ? 'Reading…' : 'Choose or drop policy'}
        </button>
      </section>
      {!review && !busy && (
        <section className="dc-examples">
          <h2>Try a sample policy</h2>
          <p>
            Explore real changes without a file. Choose an example to see which sites would open or
            stay blocked. You can close the comparison without saving.
          </p>
          <div>
            {examples.map((example) => (
              <button type="button" key={example.name} onClick={() => previewExample(example)}>
                <strong>
                  {example.name}
                  <ArrowRight size={17} />
                </strong>
                <span>Keep working</span>
                {example.work.join(', ')}
                <span>Keep blocked</span>
                {example.block.join(', ')}
              </button>
            ))}
          </div>
        </section>
      )}
      {status && (
        <p role="status" className="dc-panel">
          {status}
        </p>
      )}
      {review && review.key !== key && (
        <div className="dc-panel dc-row" role="status">
          Your draft changed. Compare the file again.
          <button
            type="button"
            className="secondary-button"
            onClick={() => setReview({ ...review, key })}
          >
            Refresh comparison
          </button>
        </div>
      )}
      {typeof result === 'string' && (
        <p role="alert" className="dc-panel">
          {result}
        </p>
      )}
      {plan && review && (
        <section className="dc-panel dc-comparison">
          <div className="dc-row">
            <h2>
              {policyName(rules.activePolicyId)} <ArrowRight size={19} />{' '}
              {policyName(plan.settings.activePolicyId)}
            </h2>
            <span>
              {review.example
                ? 'Sample · ' + review.example
                : 'File saved ' + new Date(review.file.createdAt).toLocaleDateString()}
            </span>
          </div>
          {review.file.warnings.map((w) => (
            <p className="dc-warning" key={w}>
              {w}
            </p>
          ))}
          {plan.allowOrderChanged && (
            <p className="dc-warning">
              The order of allowed sites differs. Applying this order changes the browser
              fingerprint even if the same sites are allowed.
            </p>
          )}
          <div className="dc-counts">
            <div>
              <b>{plan.rows.length}</b>Names affected
            </div>
            <div>
              <b>{plan.exceptions.length}</b>Exception changes
            </div>
            <div>
              <b>{plan.checks.length}</b>New site checks
            </div>
          </div>
          <details>
            <summary>Review preferences and exceptions</summary>
            {plan.categories.map((c) => (
              <p key={c.id}>
                {c.name} · {plan.settings.enabledCategories[c.id] ? 'Enable' : 'Disable'}
              </p>
            ))}
            <p>
              Strict mode · {rules.strictMode ? 'On' : 'Off'} →{' '}
              {plan.settings.strictMode ? 'On' : 'Off'}
            </p>
            <p>
              Format · {exportLabels[rules.exportFormat]} →{' '}
              {exportLabels[plan.settings.exportFormat]}
            </p>
            {plan.exceptions.map((e) => (
              <p key={e.rule + e.host}>
                {e.added ? 'Add' : 'Remove'} {e.rule} · {e.host}
              </p>
            ))}
            {plan.checks.map((c) => (
              <p key={c.field + c.host}>
                Add {intentions[c.field].toLowerCase()} · {c.host}
              </p>
            ))}
          </details>
          {plan.rows.length > 0 && (
            <>
              <p>
                Known names and aliases only. Browser rules also affect unlisted subdomains. Shared
                services with high breakage risk appear first.
              </p>
              <div className="dc-filters">
                <label>
                  <Search size={16} />
                  <input
                    value={query}
                    type="search"
                    aria-label="Search changes"
                    placeholder="Find a site or service"
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Filter changes"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="all">All changes</option>
                  <option value="block">Newly blocked</option>
                  <option value="allow">Newly allowed</option>
                  <option value="risk">High risk</option>
                </select>
              </div>
              <div className="dc-change-list">
                <table>
                  <thead>
                    <tr>
                      <th>Site</th>
                      <th>Browser</th>
                      <th>Desktop</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible?.map((row) => (
                      <tr key={row.host}>
                        <th scope="row">
                          {row.host}
                          <small>
                            {row.service} {row.risk === 'high' ? ' · High risk' : ''}
                          </small>
                        </th>
                        <td data-verdict={outcome(row.browser)}>{outcome(row.browser)}</td>
                        <td data-verdict={outcome(row.desktop)}>{outcome(row.desktop)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!visible?.length && <p>No matching changes.</p>}
              </div>
            </>
          )}
          {plan.plans
            .filter((p) => !p.ready)
            .map((p) => (
              <div className="dc-warning" key={p.target}>
                <strong>{appLabel[p.target]} needs review</strong>
                {p.problem && <p>{p.problem}</p>}
                {p.conflicts.map((c) => (
                  <p key={c.host}>
                    {c.host} · {c.reason}
                  </p>
                ))}
              </div>
            ))}
          <p>
            {!plan.changed
              ? 'This file would leave your settings unchanged.'
              : changesAllowed
                ? 'This replaces your categories and exceptions. You can undo the draft edit. Installed rules stay unchanged.'
                : 'Resolve transfer issues or conflicting checks before replacing your draft.'}
          </p>
          <div className="dc-row">
            <button className="secondary-button" type="button" onClick={() => setReview(undefined)}>
              Close comparison
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={!changesAllowed}
              onClick={() => {
                if (!changesAllowed) return
                rules.replaceSettings(plan.settings)
                setReview(undefined)
                setStatus('Draft replaced. Installed rules are unchanged.')
              }}
            >
              Approve replacement
            </button>
          </div>
        </section>
      )}
    </>
  )
}
