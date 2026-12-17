import { ImportPolicy } from './ImportPolicy'
import { useState } from 'react'
import { maxDesktopChecks } from './setup'
import { AlertTriangle, CircleCheck, Plus, X } from 'lucide-react'
import { canonicalHost } from '../lib/blocklists'
import type { compileImpact, Requirement } from '../lib/impact'
import type { RulesSettings } from '../lib/rules-storage'

type Props = {
  impact: ReturnType<typeof compileImpact>
  settings: RulesSettings
  update: (value: RulesSettings) => void
  disabled: boolean
  onEdit: () => void
  onSetup: () => void
}

export function Checks({ impact, settings, update, disabled, onEdit, onSetup }: Props) {
  const [input, setInput] = useState('')
  const [kind, setKind] = useState<Requirement>('mustWork')
  const [error, setError] = useState('')
  const checks = impact.check('desktop')
  const differences = impact.differences
  const conflicts = checks.filter((item) => item.verdict !== 'pass')
  return (
    <section className="panel desktop-checks">
      <div className="setup-check-heading">
        <h2>What should keep working?</h2>
        <button className="review-button" disabled={disabled} onClick={onSetup}>
          <Plus size={15} /> Add sites in bulk
        </button>
      </div>
      <p>
        Test this policy before applying it. These checks stay on your computer and never create
        exceptions.
      </p>
      <ImportPolicy settings={settings} update={update} disabled={disabled} />
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const host = canonicalHost(input)
          if (!host) return setError('Enter a hostname or web address.')
          if (checks.length >= maxDesktopChecks)
            return setError('Remove a check before adding more than 100.')
          if (checks.some((item) => item.host === host))
            return setError('This hostname already has a check. Remove it to change its goal.')
          update({ ...settings, [kind]: [...(settings[kind] ?? []), host] })
          setInput('')
          setError('')
        }}
      >
        <select
          aria-label="Expected outcome"
          value={kind}
          disabled={disabled}
          onChange={(event) => setKind(event.currentTarget.value as Requirement)}
        >
          <option value="mustWork">Must keep working</option>
          <option value="mustBlock">Must be blocked</option>
        </select>
        <input
          aria-label="Hostname to test"
          placeholder="api.openai.com"
          maxLength={2048}
          value={input}
          disabled={disabled}
          onChange={(event) => setInput(event.target.value)}
        />
        <button className="primary" disabled={disabled}>
          <Plus size={15} /> Add check
        </button>
      </form>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div role="status">
        {conflicts.length > 0 && (
          <p className="warning">
            <AlertTriangle size={17} />
            Resolve {conflicts.length} {conflicts.length === 1 ? 'conflict' : 'conflicts'} before
            applying.
            <button onClick={onEdit}>Edit exceptions</button>
          </p>
        )}
        {checks.map(({ kind: goal, host, verdict, reason, source }) => (
          <div className="assertion" key={goal + host}>
            {verdict === 'pass' ? <CircleCheck size={17} /> : <AlertTriangle size={17} />}
            <div>
              <strong>{host}</strong>
              <p>
                {goal === 'mustWork' ? 'Must keep working' : 'Must be blocked'} ·{' '}
                {verdict === 'pass' ? 'Matches policy' : 'Conflict'}
              </p>
              <small>
                {reason}
                {source && ' · ' + source}
              </small>
            </div>
            <button
              className="icon-button"
              disabled={disabled}
              aria-label={
                'Remove ' +
                (goal === 'mustWork' ? 'must-work' : 'must-block') +
                ' check for ' +
                host
              }
              onClick={() =>
                update({
                  ...settings,
                  [goal]: settings[goal]?.filter((name) => name !== host),
                })
              }
            >
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
      <details>
        <summary>{differences.length} catalog differences with the browser extension</summary>
        <p>
          Predictions for this policy. A separate extension, proxy or DNS service can still block a
          site. Aegis has not contacted these hosts.
        </p>
        {differences.map(({ host }) => {
          const result = impact.trace(host, 'browser')
          return (
            <div className="assertion" key={host}>
              <div>
                <strong>{host}</strong>
                <p>Desktop · {impact.desktop.has(host) ? 'Block' : 'No entry'}</p>
                <p>
                  Browser · {result.reason}
                  {result.source && ' · ' + result.source}
                </p>
              </div>
            </div>
          )
        })}
      </details>
    </section>
  )
}
