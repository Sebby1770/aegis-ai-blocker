import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { Link } from '../../components/Link'
import { compileImpact, sharingCopy } from '../../lib/impact'
import { createPolicyBackup, parsePolicyBackup, type PolicyImport } from '../../lib/policy-backup'
import { useRules } from '../../lib/rules-context'
import { useSaas } from '../../lib/saas-context'
import { RestorePreview } from './PolicyBackup'
import './policy-workspace.css'
import './impact.css'
import './pilot.css'

const statusSchema = z.object({
  revision: z.int().min(0).max(100),
  paused: z.boolean(),
  devices: z
    .array(
      z.object({
        id: z.uuid(),
        label: z.string(),
        approval: z.string().nullable(),
        desired: z.number().nullable(),
        result: z.enum(['pending', 'declined', 'failed', 'applied']).nullable(),
        digest: z.string().nullable(),
        observedAt: z.string().nullable(),
        checkedAt: z.string().nullable(),
        adapter: z.string().nullable(),
        stale: z.boolean(),
      }),
    )
    .max(100),
})
type Status = z.infer<typeof statusSchema>
const errors: Record<string, string> = {
  revision_conflict:
    'A newer revision exists. Refresh and compare it with this draft before publishing.',
  checks_incomplete:
    'Every earlier recipient must report a fresh, successful readback before expanding.',
  one_canary_required: 'Start with one browser, then wait for its rule check.',
  pilot_not_found: 'The request expired or is unavailable. Refresh the list and try a new code.',
  paused: 'Resume the pilot first.',
  pilot_disabled: 'This server has not enabled the pilot.',
  revision_limit: 'The pilot has reached its 100-revision limit.',
  invalid_request: 'Check the code and policy. A browser list can contain up to 500 entries.',
}
type Operation = { action: string; [key: string]: unknown }

export function Pilot() {
  const { session } = useSaas()
  if (!session)
    return (
      <section className="panel">
        <h1>Browser pilot</h1>
        <Link to="/app/account">Sign in to manage enrolled browsers</Link>
      </section>
    )
  return <Console key={session.user.id} token={session.access_token} />
}

function Console({ token }: { token: string }) {
  const rules = useRules()
  const [status, setStatus] = useState<Status>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState<Operation>()
  const [selection, setSelection] = useState<string[]>([])
  const [code, setCode] = useState('')
  const [label, setLabel] = useState('')
  const [confirm, setConfirm] = useState('')
  const [revision, setRevision] = useState(0)
  const [review, setReview] = useState<{ id: number; policy: PolicyImport }>()
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const settings = sharingCopy(rules)
  const issues = compileImpact(rules)
    .check('browser')
    .filter((c) => c.verdict !== 'pass')
  const oversized = [rules.allowDomains, rules.blockDomains].some((list) => list.length > 500)
  const active = status?.devices.filter((d) => d.desired === status.revision) ?? []
  const locked = active.some((d) => d.stale || d.result !== 'applied')
  async function run(op: Operation) {
    if (busy) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    setRetry(undefined)
    try {
      const response = await fetch('/api/pilot', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        body: JSON.stringify(op),
      })
      const data = await response.json()
      if (!response.ok) {
        setError(
          errors[data.error] ??
            'Could not complete this request. Refresh the pilot and check your session.',
        )
        return
      }
      if (op.action === 'read') {
        const policy = parsePolicyBackup(JSON.stringify(data.backup))
        Object.assign(policy.settings, { mustWork: rules.mustWork, mustBlock: rules.mustBlock })
        setReview({ id: Number(op.revision), policy })
      } else {
        const next = statusSchema.parse(data)
        setStatus(next)
        setSelection([])
        setReview(undefined)
        setRevision(next.revision)
        if (op.action === 'pair') {
          setCode('')
          setLabel('')
        }
        if (op.action === 'erase') setConfirm('')
      }
    } catch {
      if (controller.signal.aborted) return
      setError('No confirmation received. Refresh to check the current state.')
      if (op.operationId) setRetry(op)
    } finally {
      setBusy(false)
    }
  }
  const refresh = () => run({ action: 'status' })
  return (
    <>
      <header className="topbar overview-heading">
        <div>
          <h1>Browser pilot</h1>
          <p className="topbar-copy">Changes require approval in each paired Chromium profile.</p>
        </div>
        <button className="secondary-button" onClick={refresh} disabled={busy}>
          {status ? 'Refresh' : 'Load pilot'}
        </button>
      </header>
      <div className="impact pilot" aria-busy={busy}>
        {error && (
          <div role="alert">
            {error}{' '}
            {retry && (
              <button className="secondary-button" disabled={busy} onClick={() => run(retry)}>
                Retry same revision
              </button>
            )}
          </div>
        )}
        {!status ? (
          <section className="review-card">
            <h2>Private rollout</h2>
            <p>
              Load your account’s browser labels, assignments and last check times. The pilot does
              not collect browsing history. Local requirements stay on this device.
            </p>
          </section>
        ) : (
          <fieldset disabled={busy}>
            <section className="review-card">
              <div className="impact-line">
                <h2>
                  Revision {status.revision} · {status.paused ? 'Paused' : 'Open for review'}
                </h2>
                <button
                  className="secondary-button"
                  onClick={() => run({ action: status.paused ? 'resume' : 'pause' })}
                >
                  {status.paused ? 'Resume' : 'Pause rollout'}
                </button>
              </div>
              <p>
                Pausing stops distribution. Browsers keep installed rules. Publishing saves a new
                copy and requires a separate assignment.
              </p>
              <details>
                <summary>Review and publish this draft</summary>
                <p>
                  These settings and domain exceptions will go to your account. Your local checks
                  stay here.
                </p>
                <pre>{JSON.stringify(settings, null, 2)}</pre>
                {oversized && <p>Reduce each exception list to 500 or fewer entries.</p>}
                {!!issues.length && (
                  <p>
                    <Link to="/app/impact">Resolve {issues.length} conflicts first</Link>
                  </p>
                )}
                <button
                  className="primary-button"
                  disabled={oversized || !!issues.length}
                  onClick={() =>
                    run({
                      action: 'publish',
                      base: status.revision,
                      operationId: crypto.randomUUID(),
                      backup: JSON.parse(createPolicyBackup(settings)),
                    })
                  }
                >
                  Publish revision {status.revision + 1}
                </button>
              </details>
              {status.revision > 0 && (
                <>
                  <div className="impact-line">
                    <select
                      aria-label="Revision"
                      value={revision}
                      onChange={(e) => {
                        setRevision(Number(e.target.value))
                        setReview(undefined)
                      }}
                    >
                      {Array.from({ length: status.revision }, (_, i) => (
                        <option key={i} value={i + 1}>
                          Revision {i + 1}
                        </option>
                      ))}
                    </select>
                    <button
                      className="secondary-button"
                      onClick={() => run({ action: 'read', revision })}
                    >
                      Compare with draft
                    </button>
                  </div>
                  {review && (
                    <>
                      <RestorePreview
                        pending={review.policy}
                        cancel={() => setReview(undefined)}
                        restore={() => {
                          rules.replaceSettings(review.policy.settings)
                          setReview(undefined)
                        }}
                      />
                      {review.id !== status.revision && (
                        <button
                          className="secondary-button"
                          disabled={
                            review.policy.warnings.length > 0 ||
                            compileImpact(review.policy.settings)
                              .check('browser')
                              .some((c) => c.verdict !== 'pass')
                          }
                          onClick={() =>
                            run({
                              action: 'restore',
                              base: status.revision,
                              source: review.id,
                              operationId: crypto.randomUUID(),
                            })
                          }
                        >
                          Publish revision {review.id} as revision {status.revision + 1}
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
            <section className="review-card">
              <h2>Paired browsers · {status.devices.length}</h2>
              <p>
                Start with one browser. Later groups require successful checks from every earlier
                recipient in the last ten minutes. Refresh for the latest reports.
              </p>
              {status.devices.map((device) => (
                <div key={device.id} className="pilot-device">
                  <label>
                    <input
                      type="checkbox"
                      checked={selection.includes(device.id)}
                      disabled={
                        !!device.approval ||
                        device.desired === status.revision ||
                        status.paused ||
                        !status.revision ||
                        locked
                      }
                      onChange={(e) =>
                        setSelection(
                          e.target.checked
                            ? [...selection, device.id]
                            : selection.filter((id) => id !== device.id),
                        )
                      }
                    />
                    <strong>{device.label}</strong>
                  </label>
                  {device.approval ? (
                    <p>
                      Enter in extension to finish pairing · <b>{device.approval}</b>
                    </p>
                  ) : (
                    <div>
                      <p>
                        {device.desired ? 'Revision ' + device.desired : 'Unassigned'} ·{' '}
                        {device.result ?? 'Awaiting assignment'}
                        {device.stale ? ' · Stale or unconfirmed' : ''}
                      </p>
                      <p>
                        Last contact ·{' '}
                        {device.observedAt ? new Date(device.observedAt).toLocaleString() : 'None'}
                      </p>
                      {device.checkedAt && (
                        <details>
                          <summary>Reported {new Date(device.checkedAt).toLocaleString()}</summary>
                          Adapter {device.adapter} · {device.digest ?? 'No digest'}
                        </details>
                      )}
                    </div>
                  )}
                  <details>
                    <summary>Revoke</summary>
                    <p>Disconnect this browser? Installed rules will remain.</p>
                    <button
                      className="secondary-button"
                      onClick={() => run({ action: 'revoke', deviceId: device.id })}
                    >
                      Confirm revocation
                    </button>
                  </details>
                </div>
              ))}
              {locked && (
                <p role="status">
                  Expansion on hold. Check pending, failed, declined or stale browser reports.
                </p>
              )}
              <button
                className="primary-button"
                disabled={
                  !selection.length ||
                  locked ||
                  status.paused ||
                  !status.revision ||
                  (!active.length && selection.length !== 1)
                }
                onClick={() =>
                  run({ action: 'assign', revision: status.revision, deviceIds: selection })
                }
              >
                Assign to selected browsers ({selection.length})
              </button>
            </section>
            <section className="review-card">
              <h2>Pair a browser</h2>
              <p>
                Open the extension’s pilot page. Enter its single-use code here, then return the
                confirmation code to the same profile.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void run({ action: 'pair', code: code.trim(), label: label.trim() })
                }}
              >
                <input
                  aria-label="Browser label"
                  placeholder="Browser label"
                  required
                  maxLength={50}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
                <input
                  aria-label="Pairing code"
                  placeholder="32-character pairing code"
                  required
                  autoComplete="off"
                  maxLength={32}
                  pattern="[0-9a-fA-F]{32}"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
                <button className="secondary-button" disabled={!label.trim()}>
                  Pair browser
                </button>
              </form>
            </section>
            <details className="review-card">
              <summary>Delete pilot records</summary>
              <p>
                This permanently removes all pilot revisions, connections and receipts. Personal
                saves and installed rules remain. Type DELETE PILOT to confirm.
              </p>
              <input
                aria-label="Delete confirmation"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
              <button
                className="secondary-button"
                disabled={confirm !== 'DELETE PILOT'}
                onClick={() => run({ action: 'erase', confirm })}
              >
                Delete pilot data
              </button>
            </details>
          </fieldset>
        )}
      </div>
    </>
  )
}
