import { useMemo, useState, useRef } from 'react'
import {
  ArrowRight,
  Download,
  Globe,
  HardDrive,
  LockKeyhole,
  Monitor,
  ScanSearch,
  ShieldCheck,
  X,
} from 'lucide-react'
import { downloadText } from '../lib/download'
import type { compileImpact } from '../lib/impact'
import type { RulesSettings } from '../lib/rules-storage'
import { parseSites } from './desktop-health'
import { inspectSites, previewSiteFixes, siteSummary } from './site-inspection'
import type { DesktopStatus, SiteReport } from './types'
import { SiteList } from './SiteList'
import './site-inspector.css'

type Props = {
  settings: RulesSettings
  impact: ReturnType<typeof compileImpact>
  known: DesktopStatus | null
  initial: string[]
  disabled: boolean
  repair: boolean
  pending: boolean
  save: (value: RulesSettings) => void
  review: () => void
  fix: () => void
  exceptions: () => void
  refresh: () => void
}

const filterLabels = {
  all: 'All sites',
  other: 'Other entries',
  changed: 'Draft changes',
  diverges: 'Browser differs',
  conflict: 'Failed checks',
}
type Filter = keyof typeof filterLabels
type Batch = { names: string[]; report: SiteReport | null; at: Date }
type Edits = {
  base: RulesSettings
  revision?: string
  names: string[]
  preview?: ReturnType<typeof previewSiteFixes>
}

export function SiteInspector({
  settings,
  impact,
  known,
  initial,
  disabled,
  repair,
  pending,
  save,
  review,
  fix,
  exceptions,
  refresh,
}: Props) {
  const [input, setInput] = useState(() => initial.join('\n'))
  const [batch, setBatch] = useState<Batch>()
  const [edits, setEdits] = useState<Edits>()
  const [reading, setReading] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<RulesSettings>()
  const field = useRef<HTMLTextAreaElement>(null)
  const rows = useMemo(
    () => (batch ? inspectSites(batch.names, impact, known, batch.report) : []),
    [batch, impact, known],
  )
  const counts = siteSummary(rows, !!known?.demo)
  const stale = !!batch?.report && batch.report.revision !== known?.revision
  const invalidated =
    !!edits && (edits.base !== settings || edits.revision !== known?.revision)
  const locked = disabled || reading
  const preview = edits?.preview
  const visible = filter === 'all' ? rows : rows.filter((row) => row[filter])
  const savedChecks = [
    ...new Set([...(settings.mustWork ?? []), ...(settings.mustBlock ?? [])]),
  ]
  const editCount = edits?.names.length ?? 0
  const reset = (value: string) => {
    setInput(value)
    setBatch(undefined)
    setEdits(undefined)
    setSaved(undefined)
    setError('')
    setFilter('all')
  }
  async function check() {
    if (locked) return
    setError('')
    setSaved(undefined)
    try {
      const names = parseSites(input)
      if (!names.length) throw Error('Add a site or try the example first.')
      reset(names.join('\n'))
      setReading(true)
      const report =
        (await window.aegisDesktop?.checkSites(names).catch(() => null)) ?? null
      setBatch({ names, report, at: new Date() })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check your addresses and try again.')
    } finally {
      setReading(false)
    }
  }
  function toggle(host: string) {
    const names = edits?.names ?? []
    const next = names.includes(host)
      ? names.filter((name) => name !== host)
      : [...names, host]
    setEdits(
      next.length
        ? { base: settings, revision: known?.revision, names: next }
        : undefined,
    )
    setError('')
    setSaved(undefined)
  }
  function propose() {
    if (!edits || invalidated || stale) return
    try {
      const proposal = previewSiteFixes(
        settings,
        rows.filter((row) => edits.names.includes(row.host)),
      )
      setEdits({ ...edits, preview: proposal })
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Review these exceptions manually.')
    }
  }
  return (
    <div className="site-inspector">
      <form
        className={'si-query' + (batch ? ' si-compact' : '')}
        onSubmit={(event) => {
          event.preventDefault()
          void check()
        }}
      >
        {batch ? (
          <div className="si-read">
            <div className="si-counts">
              <div>
                <strong>{counts.installedBlocks ?? '–'}</strong>Installed blocks
              </div>
              <div>
                <strong>{counts.draftDifferences ?? '–'}</strong>Draft changes
              </div>
              <div>
                <strong>{counts.browserDifferences}</strong>Browser differences
              </div>
              <div>
                <strong>{counts.otherMappings ?? '–'}</strong>Other entries
              </div>
            </div>
            <div className="si-recheck">
              <button type="submit" className="primary" disabled={locked}>
                Check again
              </button>
              <button
                type="button"
                onClick={() => {
                  reset(input)
                  requestAnimationFrame(() => field.current?.focus())
                }}
              >
                Edit list
              </button>
              <button type="button" onClick={() => reset('')}>
                Clear list
              </button>
            </div>
          </div>
        ) : (
          <>
            <header>
              <h2>
                <ScanSearch size={20} />
                Why is a website blocked?
              </h2>
              <span>
                <LockKeyhole size={13} />
                Checked on this computer
              </span>
            </header>
            <p>
              Paste up to 100 websites, one per line. Compare the installed rules, your
              draft and entries outside Aegis. No sites are contacted.
            </p>
            <div className="si-field">
              <textarea
                ref={field}
                rows={4}
                aria-label="Websites to inspect"
                value={input}
                disabled={reading}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                maxLength={65536}
                placeholder={'chatgpt.com\napi.openai.com\nwww.claude.ai'}
                onChange={(e) => reset(e.target.value)}
              />
              <button className="primary" disabled={locked}>
                {reading ? 'Checking…' : 'Inspect sites'}
                <ArrowRight size={15} />
              </button>
            </div>
            <div className="si-shortcuts">
              <button
                type="button"
                disabled={reading}
                onClick={() =>
                  reset(
                    'chatgpt.com\napi.openai.com\nwww.claude.ai\n' +
                      (known?.demo ? 'local.example' : 'docs.example'),
                  )
                }
              >
                Try example
              </button>
              {savedChecks.length > 0 && savedChecks.length <= 100 && (
                <button
                  type="button"
                  disabled={reading}
                  onClick={() => reset(savedChecks.join('\n'))}
                >
                  Use saved checks ({savedChecks.length})
                </button>
              )}
              {input && (
                <button type="button" disabled={reading} onClick={() => reset('')}>
                  <X size={14} />
                  Clear list
                </button>
              )}
            </div>
          </>
        )}
      </form>
      {!batch && (
        <section className="panel si-guide">
          {error && (
            <p className="warning" role="alert">
              {error}
            </p>
          )}
          <h2>What the results mean</h2>
          <div>
            <Monitor size={20} />
            <p>
              <strong>Installed and draft</strong>The hosts file applies to exact names.
              A block for a parent site doesn’t automatically block a subdomain.
            </p>
          </div>
          <div>
            <Globe size={20} />
            <p>
              <strong>Browser forecast</strong>See which subdomains the browser
              extension would block if you imported this draft. Its current rules are
              separate.
            </p>
          </div>
          <div>
            <HardDrive size={20} />
            <p>
              <strong>Other entries</strong>A second mapping in the hosts file can
              change how the site opens. Aegis never edits these entries.
            </p>
          </div>
          <small>
            Only selected fixes are added to your draft. Leaving this screen clears the
            temporary list.
          </small>
        </section>
      )}
      {batch && (
        <>
          {stale && (
            <p className="warning" role="alert">
              The hosts file changed. Check status and run the inspection again.
            </p>
          )}
          {!batch.report && (
            <p className="warning" role="alert">
              Other entries could not be read. Check status and try again.
            </p>
          )}
          {saved === settings && (
            <p role="status" className="si-success">
              <ShieldCheck size={16} />
              Draft updated. Use Undo to reverse this edit. Installed entries are
              unchanged.
            </p>
          )}
          <section className="panel si-results" aria-label="Inspected sites">
            <header>
              <div>
                <h2>
                  <span role="status">
                    {rows.length} {rows.length === 1 ? 'site' : 'sites'} checked
                  </span>
                </h2>
                <small>
                  {known?.demo ? 'Simulated' : 'Local inspection'} ·{' '}
                  {batch.at.toLocaleTimeString()} · Browser results predict this draft
                  only
                </small>
              </div>
              <div className="si-actions">
                <select
                  aria-label="Filter inspected sites"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value as Filter)}
                >
                  {Object.entries(filterLabels).map(([id, label]) => (
                    <option value={id} key={id}>
                      {label} (
                      {id === 'all'
                        ? rows.length
                        : rows.filter((r) => r[id as Exclude<Filter, 'all'>]).length}
                      )
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="refresh"
                  disabled={locked || !known || stale}
                  onClick={() =>
                    downloadText(
                      'aegis-site-summary.json',
                      JSON.stringify(counts, null, 2),
                    )
                  }
                >
                  <Download size={15} />
                  Save counts
                </button>
              </div>
            </header>
            <SiteList
              rows={visible}
              selected={edits?.names ?? []}
              disabled={
                !!preview ||
                locked ||
                stale ||
                invalidated ||
                !batch.report ||
                !known?.revision
              }
              toggle={toggle}
            />
            <small>
              Open a row to see why. “No entry” means no Aegis block here. A count
              report omits site names and addresses.
            </small>
          </section>
          <section className="panel si-edit">
            {invalidated || stale || !batch.report || !known?.revision ? (
              <div role="alert" className="si-controls">
                <p>
                  {invalidated
                    ? 'Your draft or installed rules changed. Check again before editing.'
                    : 'An up-to-date inspection is required to edit the draft.'}
                </p>
                <button
                  className="refresh"
                  disabled={locked}
                  onClick={() => {
                    setEdits(undefined)
                    refresh()
                  }}
                >
                  Refresh status
                </button>
              </div>
            ) : preview ? (
              <>
                <header>
                  <h2>Review draft edits</h2>
                  <button
                    className="refresh"
                    onClick={() => setEdits(edits && { ...edits, preview: undefined })}
                  >
                    Edit selection
                  </button>
                </header>
                {preview.allows.length > 0 && (
                  <p>
                    <strong>Allow</strong> {preview.allows.join(', ')}
                  </p>
                )}
                {preview.blocks.length > 0 && (
                  <p>
                    <strong>Block</strong> {preview.blocks.join(', ')}
                  </p>
                )}
                <p>
                  Allows also remove blocks for listed subdomains. Blocks add the name
                  and its www alias when possible. Importing into the browser affects
                  subdomains.
                </p>
                <details>
                  <summary>
                    Exact entries · {preview.changes.added.length} to add ·{' '}
                    {preview.changes.removed.length} to remove
                  </summary>
                  {preview.changes.added.map((host) => (
                    <p key={host}>+ Block {host}</p>
                  ))}
                  {preview.changes.removed.map((host) => (
                    <p key={host}>− Remove block for {host}</p>
                  ))}
                </details>
                {rows.some((row) => row.other && edits?.names.includes(row.host)) && (
                  <p className="warning">
                    Entries outside Aegis stay in place and may still affect access.
                  </p>
                )}
                {preview.issue && <p className="warning">{preview.issue}</p>}
                {preview.blocked.length > 0 && (
                  <p role="alert" className="warning">
                    Conflicts with saved checks for{' '}
                    {preview.blocked.map((c) => c.host).join(', ')}. Adjust the
                    selection first.
                  </p>
                )}
                <div className="si-controls">
                  <small>
                    Installed rules stay unchanged until you approve installation.
                  </small>
                  <button
                    className="primary"
                    disabled={!preview.ready || locked}
                    onClick={() => {
                      if (invalidated || stale || !preview.ready || locked) return
                      save(preview.next)
                      setEdits(undefined)
                      setFilter('all')
                      setSaved(preview.next)
                    }}
                  >
                    Save draft edits
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="si-controls">
                  <div>
                    <h2>{editCount ? editCount + ' selected' : 'Change your draft'}</h2>
                    {editCount ? (
                      <p>{edits?.names.join(', ')}</p>
                    ) : (
                      <p>
                        Choose sites to switch between blocked and allowed. Review all
                        affected entries before saving.
                      </p>
                    )}
                  </div>
                  <button
                    className="primary"
                    onClick={propose}
                    disabled={!editCount || locked}
                  >
                    Preview edits <ArrowRight size={15} />
                  </button>
                </div>
                {error && (
                  <p role="alert" className="warning">
                    {error}
                    <button onClick={exceptions}>
                      Exceptions <ArrowRight size={14} />
                    </button>
                  </p>
                )}
              </>
            )}
            <div className="si-links">
              <button
                className="review-button"
                disabled={!known || locked || !!editCount}
                onClick={review}
              >
                {pending ? 'Review installation' : 'View installed entries'}
                <ArrowRight size={14} />
              </button>
              {repair && (
                <button
                  className="review-button"
                  disabled={locked || !!editCount}
                  onClick={fix}
                >
                  Review repair <ArrowRight size={14} />
                </button>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
