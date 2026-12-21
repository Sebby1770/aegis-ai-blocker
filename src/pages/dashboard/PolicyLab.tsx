import { useMemo, useState } from 'react'
import {
  ArrowRight,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Globe2,
  LockKeyhole,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import {
  analyzeSites,
  labReport,
  readSites,
  samples,
  siteCSV,
  targetLabels,
  type Goal,
  type Site,
} from '../../lib/policy-lab'
import { destinations } from '../../lib/impact'
import { useRules } from '../../lib/rules-context'
import { policies } from '../../lib/policies'
import { presetDraft } from '../../lib/guided-setup'
import { createPolicyBackup } from '../../lib/policy-backup'
import { downloadText } from '../../lib/download'
import { LabApproval, ListEditor } from './LabDialogs'
import { PolicyTransfer } from './PolicyTransfer'
import './lab.css'

const length = 25
type Sample = keyof typeof samples
const names = Object.keys(samples) as Sample[]
const filters = ['All sites', 'Conflicts', 'App differences', 'High risk'] as const
const goalLabels = { allow: 'Keep working', block: 'Keep blocked', check: 'Check only' }
type Row = ReturnType<typeof analyzeSites>['rows'][number]

function LabRow({
  row,
  formats,
  toggle,
  expanded,
  change,
  remove,
}: {
  row: Row
  formats: boolean
  expanded: boolean
  toggle: () => void
  change: (goal: Goal) => void
  remove: () => void
}) {
  const traces = formats ? row.traces.slice(3) : row.traces.slice(0, 3)
  return (
    <div className="lab-record">
      <div className="lab-grid">
        <button type="button" className="lab-domain" aria-expanded={expanded} onClick={toggle}>
          <ChevronRight size={16} />
          <span>
            <b>{row.host}</b>
            <small>
              {row.service ?? 'Outside catalog'}
              {row.risk === 'high' ? ' · High risk' : ''}
            </small>
          </span>
        </button>
        <select
          aria-label={'Goal for ' + row.host}
          value={row.goal}
          onChange={(e) => change(e.target.value as Goal)}
        >
          {Object.entries(goalLabels).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
        {traces.map((t) => {
          const fail =
            !t.unsupported && row.goal !== 'check' && t.blocked !== (row.goal === 'block')
          const label = t.unsupported ? 'Unknown' : t.blocked ? 'Block' : 'Allow'
          const Icon = fail ? TriangleAlert : t.blocked ? ShieldCheck : Check
          return (
            <button
              key={t.target}
              onClick={toggle}
              className="lab-cell"
              aria-label={
                row.host +
                ' · ' +
                targetLabels[t.target] +
                ' · ' +
                label +
                (fail ? ' · Conflict' : '')
              }
              aria-expanded={expanded}
            >
              <small>{targetLabels[t.target]}</small>
              <span data-kind={fail ? 'fail' : label}>
                {!t.unsupported && <Icon size={14} />}
                {label}
              </span>
            </button>
          )
        })}
        <button className="lab-icon" aria-label={'Remove ' + row.host} onClick={remove}>
          <X size={15} />
        </button>
      </div>
      {expanded && (
        <div className="lab-detail">
          {traces.map((t) => (
            <section key={t.target}>
              <b>{targetLabels[t.target]}</b>
              <p>{t.unsupported ? 'This format cannot confirm the outcome.' : t.reason}</p>
              <small>{destinations[t.target]}</small>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

export function PolicyLab() {
  const rules = useRules()
  const [sites, setSites] = useState<Site[]>(() => readSites(samples.Developer).sites)
  const [source, setSource] = useState('Developer example')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<(typeof filters)[number]>('All sites')
  const [formats, setFormats] = useState(false)
  const [page, setPage] = useState(0)
  const [expanded, setExpanded] = useState('')
  const [editor, setEditor] = useState(false)
  const [approve, setApprove] = useState(false)
  const [preview, setPreview] = useState('')
  const [message, setMessage] = useState('')
  const [approved, setApproved] = useState('')
  const policy = useMemo(() => (preview ? presetDraft(rules, preview) : rules), [rules, preview])
  const result = useMemo(() => analyzeSites(policy, sites), [policy, sites])
  const key = createPolicyBackup(rules, new Date(0))
  const visible = result.rows.filter(
    (r) =>
      (filter === 'All sites' ||
        (filter === 'High risk'
          ? r.risk === 'high'
          : filter === 'Conflicts'
            ? r.conflict
            : r.difference)) &&
      (r.host + ' ' + (r.service ?? '')).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / length) - 1))
  const start = currentPage * length
  const count = result.goals - result.conflicts
  const title = policies.find((p) => p.id === rules.activePolicyId)?.name ?? 'Custom policy'
  function resetFilters() {
    setQuery('')
    setFilter('All sites')
    setPage(0)
    setExpanded('')
  }
  function replace(list: Site[], label: string, duplicates = 0) {
    setSource(label)
    setSites(list)
    resetFilters()
    setMessage(
      duplicates
        ? duplicates + (duplicates === 1 ? ' duplicate row merged.' : ' duplicate rows merged.')
        : '',
    )
    setEditor(false)
    setApproved('')
  }
  function edit(list: Site[]) {
    setSites(list)
    setSource(list.length ? 'Edited list' : 'Empty list')
    setApproved('')
    setMessage('')
    if (!list.length) resetFilters()
  }
  function sample(name: Sample) {
    if (
      !source.endsWith(' example') &&
      sites.length &&
      !confirm(
        'Replace this list with the example? Download your sites first if you want to keep them.',
      )
    )
      return
    replace(readSites(samples[name]).sites, name + ' example')
  }
  const columns = formats ? result.counts.slice(3) : result.counts.slice(0, 3)
  return (
    <div className="policy-lab">
      <header className="topbar">
        <div>
          <h1>Policy lab</h1>
          <p className="topbar-copy">Check sites across apps and files before you change a rule.</p>
        </div>
        <button type="button" className="primary-button" onClick={() => setEditor(true)}>
          <Plus size={17} />
          Add sites
        </button>
      </header>
      <section className="lab-hero">
        <div className="lab-main">
          <div className="lab-overline">
            <LockKeyhole size={14} />
            Local preview <span>·</span> {source}
          </div>
          <h2>
            {sites.length ? (
              result.goals ? (
                <>
                  {count} of {result.goals} goals met
                </>
              ) : (
                <>
                  {sites.length} {sites.length === 1 ? 'site' : 'sites'} checked
                </>
              )
            ) : (
              'Start with a site'
            )}
          </h2>
          <p>
            {!sites.length
              ? 'Paste addresses or import a list from a spreadsheet.'
              : result.conflicts
                ? 'Review the conflicts below or compare fixes across presets.'
                : result.goals
                  ? 'Your selected goals match all three app predictions.'
                  : 'Choose a goal beside a site to check it against your policy.'}
          </p>
          <button
            type="button"
            className="lab-review"
            disabled={!result.goals}
            onClick={() => setApprove(true)}
          >
            Compare fixes <ArrowRight size={16} />
          </button>
        </div>
        <div className="lab-bars">
          <strong>
            <ChartNoAxesColumn size={17} />
            Predicted blocks <span>{sites.length} sites</span>
          </strong>
          {result.counts.slice(0, 3).map((t) => (
            <div className="lab-bar" key={t.target}>
              <span>{targetLabels[t.target]}</span>
              <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
                <rect width="100" height="8" rx="2" fill="#ffffff30" />
                <rect
                  className="lab-fill"
                  width={sites.length ? (t.blocked * 100) / sites.length : 0}
                  height="8"
                  rx="2"
                  fill="#c9eca9"
                />
              </svg>
              <b>{t.blocked}</b>
            </div>
          ))}
          <small>
            {result.different} {result.different === 1 ? 'site differs' : 'sites differ'} between
            browser and desktop
          </small>
        </div>
      </section>
      <div className="lab-toolbar">
        <div className="lab-samples">
          <span>Examples</span>
          {names.map((name) => (
            <button
              key={name}
              aria-pressed={source === name + ' example'}
              onClick={() => sample(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <label className="lab-preset">
          Preview
          <select
            aria-label="Preview a policy"
            value={preview}
            onChange={(e) => {
              setPreview(e.target.value)
              setExpanded('')
              setPage(0)
            }}
          >
            <option value="">Draft · {title}</option>
            {policies.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {message && (
        <p role="status" className="lab-note">
          {message}
        </p>
      )}
      {preview && (
        <p className="lab-note">
          Preview only. Your draft still uses {title}.{' '}
          <button className="lab-light" onClick={() => setPreview('')}>
            Return to draft
          </button>
        </p>
      )}
      {approved === key && (
        <section className="lab-saved" role="status">
          <div>
            <b>Draft updated. Installed rules are unchanged.</b>
            <p>
              Download your private policy to transfer it to another app. You can undo this edit.
            </p>
          </div>
          <PolicyTransfer key={key} settings={rules} />
        </section>
      )}
      <section className="lab-table" data-formats={formats}>
        <header>
          <div className="lab-segments">
            {['Apps', 'Rule files'].map((name, i) => (
              <button
                key={name}
                aria-pressed={!!i === formats}
                onClick={() => {
                  setFormats(!!i)
                  setExpanded('')
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <label className="lab-search">
            <Search size={16} />
            <input
              type="search"
              aria-label="Find a site"
              autoComplete="off"
              spellCheck={false}
              placeholder="Site or service"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPage(0)
              }}
            />
          </label>
          <select
            aria-label="Filter site results"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as typeof filter)
              setPage(0)
            }}
          >
            {filters.map((key, i) => (
              <option value={key} key={key}>
                {key} (
                {
                  [
                    sites.length,
                    result.conflicts,
                    result.different,
                    result.rows.filter((r) => r.risk === 'high').length,
                  ][i]
                }
                )
              </option>
            ))}
          </select>
        </header>
        <p className="lab-guide">
          {formats
            ? 'Unknown means a file cannot reliably predict this result. Conflict and difference filters refer to apps.'
            : 'Select a site for its matching rules. Orange results conflict with the goal.'}
        </p>
        <div className="lab-grid lab-head">
          <span>Website</span>
          <span>Goal</span>
          {columns.map((t) => (
            <span key={t.target}>{targetLabels[t.target]}</span>
          ))}
          <span />
        </div>
        {visible.slice(start, start + length).map((row) => (
          <LabRow
            key={row.host}
            row={row}
            formats={formats}
            expanded={expanded === row.host}
            toggle={() => setExpanded(expanded === row.host ? '' : row.host)}
            change={(goal) => edit(sites.map((s) => (s.host === row.host ? { ...s, goal } : s)))}
            remove={() => edit(sites.filter((s) => s.host !== row.host))}
          />
        ))}
        {!visible.length && (
          <div className="lab-blank">
            <Globe2 size={24} />
            {sites.length ? (
              <>
                <b>No matching sites</b>
                <button className="lab-light" onClick={resetFilters}>
                  Clear filters
                </button>
              </>
            ) : (
              <button className="lab-light" onClick={() => setEditor(true)}>
                Choose sites to check
              </button>
            )}
          </div>
        )}
        <footer>
          <small>
            {visible.length
              ? start +
                1 +
                '–' +
                Math.min(start + length, visible.length) +
                ' of ' +
                visible.length +
                ' sites'
              : '0 sites'}
          </small>
          {visible.length > length && (
            <div className="lab-tools">
              <button
                className="lab-light"
                disabled={!currentPage}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous
              </button>
              <button
                className="lab-light"
                disabled={start + length >= visible.length}
                onClick={() => setPage(currentPage + 1)}
              >
                Next
              </button>
            </div>
          )}
          <button
            type="button"
            className="lab-light"
            disabled={!sites.length}
            onClick={() => {
              if (confirm('Clear the lab list? This leaves your draft unchanged.'))
                replace([], 'Empty list')
            }}
          >
            <Trash2 size={14} />
            Clear list
          </button>
        </footer>
      </section>
      <section className="lab-export">
        <div>
          <h3>Save your results</h3>
          <p>
            The summary has counts only. The private CSV includes all hostnames and goals for reuse.
            Both include all sites, even when filtered.
          </p>
        </div>
        <div className="lab-tools">
          <button
            className="secondary-button"
            disabled={!sites.length}
            onClick={() =>
              downloadText('aegis-site-summary.json', JSON.stringify(labReport(result), null, 2))
            }
          >
            <Download size={16} />
            Summary
          </button>
          <button
            className="secondary-button"
            disabled={!sites.length}
            onClick={() => downloadText('aegis-private-sites.csv', siteCSV(sites))}
          >
            <Download size={16} />
            Private CSV
          </button>
        </div>
      </section>
      <details className="lab-help">
        <summary>
          <ChevronDown size={15} />
          How these predictions work
        </summary>
        <p>
          The lab never visits a site. It uses your selected preset, exceptions and bundled rules.
          It cannot see pauses, temporary passes, installed rules or network settings. Clear list
          removes these sites from the lab. In the offline app the list stays in memory when you
          switch tools. Reset the planner or close the tab to clear it. Only approval saves goals to
          your draft.
        </p>
        {Object.entries(targetLabels).map(([key, label]) => (
          <p key={key}>
            <b>{label}</b> · {destinations[key as keyof typeof targetLabels]}
          </p>
        ))}
      </details>
      {editor && <ListEditor sites={sites} close={() => setEditor(false)} apply={replace} />}
      {approve && (
        <LabApproval
          sites={sites}
          close={() => setApprove(false)}
          applied={(v) => {
            setApproved(v)
            setPreview('')
            setApprove(false)
            resetFilters()
          }}
        />
      )}
    </div>
  )
}
