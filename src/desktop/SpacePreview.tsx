import { memo, useMemo, useState } from 'react'
import { ArrowRight, CircleCheck, Search, TriangleAlert } from 'lucide-react'
import { clockLabel, weekdays } from '../../extension/schedule.js'
import { canonicalHost, rulePack } from '../lib/blocklists'
import { dayLabel, dayTrace, duration, timeLabel } from '../lib/week'
import type { RulesSettings } from '../lib/rules-storage'
import { CompareDraft } from './DraftSwitch'
import { sameDraft } from './desktop-library'
import { compareDesktopRules, desktopDomains } from './desktop-rules'
import {
  browserCoverage,
  desktopSpacePolicies,
  previewPoint,
  type DesktopSpacePolicy,
  type OpenSpace,
} from './desktop-space'
import { SpaceWeek } from './SpaceWeek'
import type { DesktopStatus } from './types'

type Props = {
  space: OpenSpace
  current: RulesSettings
  installed: DesktopStatus | null
  disabled: boolean
  save: (settings: RulesSettings) => void
}

type Review = {
  selected: DesktopSpacePolicy
  current: RulesSettings
  revision?: string
  installed: ReturnType<typeof compareDesktopRules> | null
}

function countLabel(change: ReturnType<typeof compareDesktopRules> | null) {
  if (!change) return 'Unknown'
  if (!change.added.length && !change.removed.length) return 'Same'
  return '+' + change.added.length + ' / −' + change.removed.length
}

function detail(row: DesktopSpacePolicy) {
  return row.period
    ? dayLabel(row.period.days) + ' · ' + timeLabel(row.period)
    : 'Normal policy'
}

const PolicyDetails = memo(function PolicyDetails({ row }: { row: DesktopSpacePolicy }) {
  const { settings, model } = row
  const categories = rulePack.categories.filter((item) => settings.enabledCategories[item.id])
  return (
    <details className="space-details">
      <summary>View policy and site checks</summary>
      <p>{categories.map(({ name }) => name).join(' · ') || 'No blocked categories'}</p>
      <p>Strict mode {settings.strictMode ? 'on' : 'off'}</p>
      {(
        [
          ['Allow exceptions', settings.allowDomains],
          ['Extra blocks', settings.blockDomains],
          ['Desktop entries', [...model.desktop]],
        ] as const
      ).map(([name, list]) => (
        <details key={name}>
          <summary>
            {name} ({list.length})
          </summary>
          <ul>
            {list.map((host) => (
              <li key={host}>{host}</li>
            ))}
          </ul>
        </details>
      ))}
      <details>
        <summary>All site checks ({row.total})</summary>
        <ul>
          {model.check('desktop').map(({ host, kind, verdict, reason }) => (
            <li key={kind + host}>
              <strong>
                {host} · {kind === 'mustBlock' ? 'Keep blocked' : 'Keep working'}
              </strong>
              <p>
                {verdict === 'pass' ? 'Pass' : 'Conflict'} · {reason}
              </p>
            </li>
          ))}
        </ul>
      </details>
    </details>
  )
})

export function SpacePreview({ space, current, installed, disabled, save }: Props) {
  const { plan } = space
  const scheduled = plan.windows.length > 0
  const [point, sample] = useState<{ day: number; minute: number } | null>({
    day: 1,
    minute: 600,
  })
  const [site, setSite] = useState('cursor.com')
  const [review, setReview] = useState<Review>()
  const goals = useMemo(
    () =>
      Array.from(
        new Set([
          ...(current.mustWork ?? []),
          ...(current.mustBlock ?? []),
          ...(space.settings.mustWork ?? []),
          ...(space.settings.mustBlock ?? []),
        ]),
      ),
    [current, space],
  )
  const host = canonicalHost(site)
  const rows = useMemo(() => desktopSpacePolicies(space, current), [space, current])
  const period = point && scheduled ? dayTrace(plan, point.day, point.minute) : null
  const selected = rows[(period?.index ?? -1) + 1]
  const { model, title, conflicts } = selected
  const base = useMemo(() => desktopDomains(current), [current])
  const change = useMemo(() => {
    const names = [...model.desktop]
    return {
      draft: compareDesktopRules(base, names),
      installed: installed ? compareDesktopRules(installed.domains, names) : null,
    }
  }, [base, installed, model])
  const desktop = host ? model.trace(host, 'desktop') : null
  const browser = host ? model.trace(host, 'browser') : null
  const coverage = host && scheduled ? browserCoverage(plan, rows, host) : null
  const same = sameDraft(current, selected.settings)
  const stale =
    !!review && (review.current !== current || review.revision !== installed?.revision)
  const blocker = selected.problem
  return (
    <div className="space-preview">
      <div className="space-column">
        {scheduled && (
          <section aria-label="Schedule preview" className="space-calendar">
            <SpaceWeek plan={plan} point={point} select={sample} />
            <div className="space-reading" role="status">
              <strong>
                {point
                  ? weekdays[point.day].slice(0, 3) + ' ' + clockLabel(point.minute)
                  : 'Normal policy only'}
              </strong>
              <span>
                {title}
                {period?.until && ' · until ' + period.until}
              </span>
            </div>
          </section>
        )}
        <section className="panel space-lookup">
          <header>
            <h2>Try a website</h2>
            {goals.length > 0 && (
              <select
                aria-label="Preview a site check"
                value=""
                onChange={(event) => setSite(event.currentTarget.value)}
              >
                <option disabled value="">
                  Saved checks ({goals.length})
                </option>
                {goals.map((goal) => (
                  <option key={goal} value={goal}>
                    {goal}
                  </option>
                ))}
              </select>
            )}
          </header>
          <label className="search-box">
            <Search size={16} />
            <input
              type="search"
              aria-label="Website to preview in Space"
              autoComplete="off"
              spellCheck="false"
              maxLength={2048}
              placeholder="example.com"
              value={site}
              onChange={(e) => setSite(e.target.value)}
              onBlur={() => {
                if (host) setSite(host)
              }}
            />
          </label>
          {desktop && browser ? (
            <div aria-live="polite">
              <div className="space-verdicts">
                <span>
                  Installed
                  <strong>
                    {!installed
                      ? 'Unknown'
                      : installed.domains.includes(desktop.host)
                        ? 'Block'
                        : 'No entry'}
                  </strong>
                </span>
                <span>
                  Current draft
                  <strong>{base.includes(desktop.host) ? 'Block' : 'No entry'}</strong>
                </span>
                <span>
                  Space on desktop<strong>{desktop.blocked ? 'Block' : 'No entry'}</strong>
                </span>
              </div>
              <p>{desktop.reason}</p>
              <p className="space-browser" data-diff={desktop.blocked !== browser.blocked}>
                <strong>
                  Browser preview ·{' '}
                  {browser.blocked ? 'Block' : browser.exception ? 'Allow' : 'No rule'}
                </strong>
                {browser.reason}
              </p>
              {coverage && (
                <div className="space-coverage">
                  <div>
                    <strong>Browser week</strong>
                    <span>{duration(coverage.blocked)} blocked</span>
                  </div>
                  <div className="space-meter" aria-hidden="true">
                    <span style={{ width: (100 * coverage.blocked) / (7 * 1440) + '%' }} />
                  </div>
                  <p>
                    {coverage.open === 0
                      ? 'The browser would block this site all week.'
                      : desktop.blocked
                        ? 'This desktop policy would block an extra ' +
                          duration(coverage.open) +
                          ' beyond the browser schedule.'
                        : installed?.domains.includes(desktop.host)
                          ? 'The installed desktop entry could still block the ' +
                            duration(coverage.open) +
                            ' left open by the browser.'
                          : 'The browser and this desktop policy both leave ' +
                            duration(coverage.open) +
                            ' open.'}
                  </p>
                  <small>Standard week · predictions only</small>
                </div>
              )}
            </div>
          ) : (
            <p>Enter a valid hostname or website address.</p>
          )}
        </section>
      </div>
      <div className="space-column">
        <section className="panel space-list" aria-label="Space policies">
          <h2>Choose a policy</h2>
          <p>
            {scheduled
              ? 'Select a row or time. Copy one policy to your draft.'
              : 'This Space contains a normal policy only.'}
          </p>
          <div role="group" aria-label="Policy periods">
            {rows.map((row) => (
              <button
                key={row.index}
                aria-pressed={row === selected}
                aria-label={
                  row.period
                    ? 'Window ' + (row.index + 1) + ' ' + row.title
                    : 'Normal policy ' + row.title
                }
                aria-description={
                  detail(row) +
                  '. ' +
                  row.conflicts.length +
                  ' conflicts.' +
                  (host
                    ? ' ' +
                      host +
                      (row.model.desktop.has(host)
                        ? ' would be blocked.'
                        : ' has no desktop entry.')
                    : '')
                }
                onClick={() => sample(previewPoint(plan, row.index))}
              >
                <span className="space-key" data-tone={row.index}>
                  {row.period ? row.index + 1 : 'N'}
                </span>
                <span>
                  <strong>{row.title}</strong>
                  <small>{detail(row)}</small>
                </span>
                {row.conflicts.length > 0 && (
                  <TriangleAlert size={14} aria-label="Check conflicts" />
                )}
                {host && (
                  <span className="space-match" data-block={row.model.desktop.has(host)}>
                    {row.model.desktop.has(host) ? 'Block' : 'No entry'}
                  </span>
                )}
              </button>
            ))}
          </div>
          {host && (
            <small>
              Exact desktop entries for <strong>{host}</strong>
            </small>
          )}
        </section>
        <section className="panel space-summary">
          <h2>
            {title} · {model.desktop.size} {model.desktop.size === 1 ? 'entry' : 'entries'}
          </h2>
          <div className="space-change">
            <span>
              From draft <strong>{countLabel(change.draft)}</strong>
            </span>
            <span>
              From installed <strong>{countLabel(change.installed)}</strong>
            </span>
          </div>
          {selected.total > 0 && (
            <p className="space-checks" data-conflict={!!conflicts.length}>
              {conflicts.length ? <TriangleAlert size={16} /> : <CircleCheck size={16} />}
              {conflicts.length
                ? 'Conflicts · ' +
                  conflicts.length +
                  ' of ' +
                  selected.total +
                  '. Resolve before installation.'
                : 'Desktop checks passed · ' + selected.total + ' of ' + selected.total}
            </p>
          )}
          {blocker && (
            <p className="warning" role="alert">
              {blocker}
            </p>
          )}
          <button
            className="primary"
            disabled={disabled || same || !!blocker}
            onClick={() =>
              setReview({
                selected,
                current,
                revision: installed?.revision,
                installed: change.installed,
              })
            }
          >
            {same ? 'Already your draft' : 'Review draft changes'}{' '}
            {!same && <ArrowRight size={15} />}
          </button>
          <small>
            Copies the policy and its exceptions. Keeps your existing checks. No automatic
            switching.
          </small>
          <PolicyDetails key={selected.index} row={selected} />
        </section>
      </div>
      {review && (
        <CompareDraft
          current={review.current}
          choice={{
            label: review.selected.title + ' · ' + detail(review.selected),
            id: 'space',
            settings: review.selected.settings,
          }}
          space={{ installed: review.installed, stale }}
          disabled={disabled}
          close={() => setReview(undefined)}
          accept={() => {
            if (disabled || stale) return
            save(review.selected.settings)
          }}
        />
      )}
    </div>
  )
}
