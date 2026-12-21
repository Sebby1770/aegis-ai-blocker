import { useState } from 'react'
import {
  Activity,
  ArrowRight,
  CircleAlert,
  CircleCheck,
  Download,
  ShieldQuestion,
} from 'lucide-react'
import { downloadText } from '../lib/download'
import {
  compareSites,
  diagnosticReport,
  parseSites,
  type Installation,
} from './desktop-health'
import type { DesktopStatus } from './types'

type Props = {
  installation: Installation
  comparison: ReturnType<typeof compareSites>
  known: DesktopStatus | null
  readAt: Date | undefined
  disabled: boolean
  names: string[]
  setNames: (names: string[]) => void
  onChecks: () => void
  onInspect: () => void
  onRepair: () => void
  onDraft: () => void
  pending: boolean
}

const description = {
  unknown: [
    'Waiting for a successful check',
    'Check status again before comparing installed entries.',
  ],
  initial: [
    'No saved comparison',
    'Apply a draft to keep a confirmed list for future checks.',
  ],
  legacy: [
    'Previous snapshot has limited detail',
    'The hosts file changed. Your older snapshot only records the original count. Review the draft against installed entries.',
  ],
  confirmed: [
    'Installed rules match the last confirmation',
    'The draft can change independently. Review pending edits before applying.',
  ],
  fileChanged: [
    'Aegis entries still match',
    'The hosts file changed elsewhere. Undo is paused to protect newer edits.',
  ],
  changed: [
    'Compare with the last confirmed list',
    'Repair restores missing entries and removes unexpected ones. Pending draft edits stay separate.',
  ],
}

export function Diagnostics({
  installation,
  comparison,
  known,
  readAt,
  disabled,
  names,
  setNames,
  onChecks,
  onInspect,
  onRepair,
  onDraft,
  pending,
}: Props) {
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [reviewOnly, setReviewOnly] = useState(false)
  const { state, repair } = installation
  const [title, detail] = description[state]
  const {
    rows,
    installedConflicts,
    draftConflicts,
    repairConflicts,
    checkCount,
  } = comparison
  const flagged = rows.filter((row) => row.needsReview)
  const visible = reviewOnly ? flagged : rows
  const Icon = repair
    ? CircleAlert
    : state === 'unknown' || state === 'legacy' || state === 'initial'
      ? ShieldQuestion
      : CircleCheck
  function saveReport() {
    if (!known || !readAt) return
    const report = diagnosticReport(
      installation,
      comparison,
      readAt,
      Boolean(known.demo),
    )
    downloadText('aegis-desktop-summary.json', JSON.stringify(report, null, 2))
  }
  return (
    <div className="diagnostics">
      <section
        className="panel comparison-panel"
        aria-label="Installed rule comparison"
      >
        <div className="diagnostic-heading">
          <span className="health-symbol" data-alert={!!repair}>
            <Icon size={22} />
          </span>
          <div>
            <h2>{title}</h2>
            <p>{detail}</p>
          </div>
        </div>
        {repair && (
          <div className="repair-line">
            <span>{repair.added.length} missing</span>
            <span>{repair.removed.length} unexpected</span>
            <button
              className="review-button"
              disabled={disabled}
              onClick={onRepair}
            >
              Review repair <ArrowRight size={14} />
            </button>
          </div>
        )}
        {repair && !!repairConflicts && (
          <p className="warning">
            Restoring this list would conflict with {repairConflicts} of your
            site checks. Review your checks or apply a revised draft.
          </p>
        )}
        <div className="health-stats">
          <div>
            <strong>{known?.domains.length ?? '—'}</strong>
            <span>Installed entries</span>
          </div>
          <div>
            <strong>
              {installedConflicts === null || !checkCount
                ? '—'
                : checkCount - installedConflicts + ' / ' + checkCount}
            </strong>
            <span>Installed checks passed</span>
          </div>
          <div>
            <strong>
              {checkCount
                ? checkCount - draftConflicts + ' / ' + checkCount
                : '—'}
            </strong>
            <span>Draft checks passed</span>
          </div>
        </div>
        <div className="diagnostic-actions">
          <button className="review-button" onClick={onInspect}>
            Inspect other entries <ArrowRight size={14} />
          </button>
          <button className="review-button" onClick={onChecks}>
            Manage site checks <ArrowRight size={14} />
          </button>
          <button
            className="review-button"
            disabled={!known || disabled}
            onClick={onDraft}
          >
            {pending ? 'Review draft changes' : 'View installed entries'}{' '}
            <ArrowRight size={14} />
          </button>
        </div>
      </section>
      <section className="panel health-sites">
        <header>
          <div>
            <h2>Compare sites</h2>
            <p>
              Only exact entries in the Aegis section are checked. No
              connections are made.
            </p>
          </div>
          {rows.length > 0 && (
            <button
              className="refresh"
              aria-pressed={reviewOnly}
              onClick={() => setReviewOnly(!reviewOnly)}
            >
              {reviewOnly ? 'Show all' : 'Needs review'} (
              {reviewOnly ? rows.length : flagged.length})
            </button>
          )}
        </header>
        {rows.length > 0 ? (
          <div
            className="site-scroll"
            role="region"
            aria-label="Site comparison"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>Website</th>
                  <th>Goal</th>
                  <th>Installed</th>
                  <th>Draft</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.host + '/' + (row.kind ?? '')}
                    data-flagged={row.needsReview}
                  >
                    <th scope="row">{row.host}</th>
                    <td>
                      {row.kind === 'mustWork'
                        ? 'Keep working'
                        : row.kind === 'mustBlock'
                          ? 'Block'
                          : 'Compare'}
                    </td>
                    <td data-error={row.installedConflict}>
                      {row.installedConflict && (
                        <CircleAlert
                          aria-label="Conflicts with goal"
                          size={13}
                        />
                      )}
                      {row.actual === null
                        ? 'Unknown'
                        : row.actual
                          ? 'Blocked'
                          : 'No entry'}
                    </td>
                    <td data-error={row.draftConflict}>
                      {row.draftConflict && (
                        <CircleAlert
                          aria-label="Conflicts with goal"
                          size={13}
                        />
                      )}
                      {row.proposed ? 'Blocked' : 'No entry'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && (
              <p role="status">
                No known differences or conflicts for these sites.
              </p>
            )}
          </div>
        ) : (
          <p className="health-empty">
            Add a site check to keep it in your draft, or paste a temporary list
            below.
          </p>
        )}
        <details className="batch-sites" open={!rows.length || undefined}>
          <summary>Compare a list of websites</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              try {
                const next = parseSites(input)
                if (!next.length) throw new Error('Enter at least one website.')
                setNames(next)
                setInput('')
                setError('')
                setReviewOnly(false)
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : 'Check the list and try again.',
                )
              }
            }}
          >
            <label>
              One website per line
              <textarea
                value={input}
                placeholder={'chatgpt.com\napi.openai.com'}
                rows={3}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                maxLength={65536}
                onChange={(e) => {
                  setInput(e.target.value)
                  setError('')
                }}
              />
            </label>
            <small>
              Up to 100 temporary hostnames. Each comparison replaces your
              temporary list. Addresses stay in this window and never change
              your rules.
            </small>
            {error && (
              <p role="alert" className="warning">
                {error}
              </p>
            )}
            <button className="primary" disabled={disabled}>
              <Activity size={15} />
              Compare list
            </button>
          </form>
        </details>
        {!!names.length && (
          <button
            className="review-button clear-sites"
            onClick={() => {
              setNames([])
              setReviewOnly(false)
              setError('')
              setInput('')
            }}
          >
            Clear temporary list
          </button>
        )}
      </section>
      <section className="panel report-panel">
        <div>
          <h2>Local summary</h2>
          <p>
            Save the most recent check time, comparison status and totals. No
            hostnames, URLs or fingerprints are included.
          </p>
          {known && readAt && (
            <small>
              {known.demo ? 'Simulated' : 'Last check'} ·{' '}
              {readAt.toLocaleString()}
            </small>
          )}
        </div>
        <button
          className="refresh"
          disabled={!known || disabled || !readAt}
          onClick={saveReport}
        >
          <Download size={15} />
          Save summary
        </button>
      </section>
    </div>
  )
}
