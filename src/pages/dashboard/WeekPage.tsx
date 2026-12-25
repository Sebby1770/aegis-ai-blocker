import { useEffect, useRef, useState } from 'react'
import { Cloud, RefreshCw } from 'lucide-react'
import { Link } from '../../components/Link'
import { useSaas } from '../../lib/saas-context'
import { useWeek } from '../../lib/week-context'
import { validateWeek, weekDocument } from '../../../extension/week-file.js'
import type { Week } from '../../../extension/schedule.js'
import { rulePack } from '../../lib/blocklists'
import { WeekDialog, WeekList } from './WeekDialogs'
import { WeekPlanner } from './WeekPlanner'

type Copy = { revision: number; plan: Week | null; updatedAt: string | null; incompatible: boolean }
type Action = 'save' | 'delete'
function parseCopy(data: Record<string, unknown>): Copy {
  const { revision, plan, updatedAt, incompatible } = data
  if (
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    (updatedAt !== null &&
      (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt)))) ||
    (incompatible !== undefined && incompatible !== true)
  )
    throw Error()
  return {
    revision,
    plan: plan === null ? null : validateWeek(plan, rulePack),
    updatedAt,
    incompatible: !!incompatible,
  }
}
function WeekAccount({ token, close }: { token: string; close: () => void }) {
  const [
    {
      present: { plan },
    },
    dispatch,
  ] = useWeek()
  const [copy, setCopy] = useState<Copy>()
  const [action, setAction] = useState<Action>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  async function request(edit?: Action) {
    if (busy) return
    setBusy(true)
    setError('')
    setStatus('')
    setAction(undefined)
    const current = new AbortController()
    controller.current = current
    const timeout = window.setTimeout(() => current.abort(), 15000)
    try {
      const response = await fetch('/api/week-plan', {
        method: edit ? 'POST' : 'GET',
        cache: 'no-store',
        signal: current.signal,
        headers: {
          Authorization: 'Bearer ' + token,
          ...(edit ? { 'Content-Type': 'application/json' } : {}),
        },
        body: edit
          ? JSON.stringify({
              action: edit,
              base: copy!.revision,
              ...(edit === 'save' && { plan: weekDocument(plan, rulePack) }),
            })
          : undefined,
      })
      if (response.status === 409) {
        setCopy(undefined)
        setError('Another device changed the account copy. Check it again before saving.')
        return
      }
      if (!response.ok) throw Error()
      const next = parseCopy(await response.json())
      if (
        edit &&
        (next.revision !== copy!.revision + 1 ||
          next.incompatible ||
          JSON.stringify(next.plan) !== JSON.stringify(edit === 'delete' ? null : plan))
      )
        throw Error()
      setCopy(next)
      setStatus(
        edit === 'save'
          ? 'Week saved to your account.'
          : edit === 'delete'
            ? 'Week removed from your account.'
            : '',
      )
    } catch {
      setCopy(undefined)
      setError(
        'Could not confirm the account copy. Your week is still in this tab. Check the account again when connected.',
      )
    } finally {
      window.clearTimeout(timeout)
      setBusy(false)
    }
  }
  const exists = copy && (copy.plan || copy.incompatible)
  const equal = copy?.plan && JSON.stringify(copy.plan) === JSON.stringify(plan)
  return (
    <WeekDialog title="Account copy" close={close}>
      <p>
        Keep one week in your account. Only times, starting days, preset IDs and catalog version are
        sent when you save. Changes here never update an installed extension.
      </p>
      {error && (
        <p className="wk-warning" role="alert">
          {error}
        </p>
      )}
      {copy && (
        <>
          <h3>
            {exists ? 'Account week' : 'No saved week'}
            {copy.updatedAt && exists ? ' · ' + new Date(copy.updatedAt).toLocaleString() : ''}
          </h3>
          {copy.incompatible && (
            <p>This week uses a different catalog. You can replace or delete it.</p>
          )}
          {copy.plan && <WeekList plan={copy.plan} />}
          {equal && <p>This matches the week in this tab.</p>}
          {action === 'save' && (
            <>
              <h3>
                {exists ? 'Replace that copy with this week?' : 'Save this week to your account?'}
              </h3>
              <WeekList plan={plan} />
            </>
          )}
          {action === 'delete' && (
            <p className="wk-warning">
              Permanently remove the account copy? The current tab and your installed schedule are
              unchanged.
            </p>
          )}
        </>
      )}
      <p role="status">{busy ? 'Checking account…' : status}</p>
      <footer>
        {action ? (
          <>
            <button className="wk-light" onClick={() => setAction(undefined)}>
              Cancel
            </button>
            <button className="wk-primary" onClick={() => request(action)}>
              {action === 'save' ? 'Confirm save' : 'Confirm deletion'}
            </button>
          </>
        ) : (
          <>
            {exists && (
              <button className="wk-danger" disabled={busy} onClick={() => setAction('delete')}>
                Delete copy
              </button>
            )}
            <button className="wk-light" disabled={busy} onClick={() => request()}>
              <RefreshCw size={15} />
              {copy ? 'Refresh' : 'Check account'}
            </button>
            {copy?.plan && !equal && (
              <button
                className="wk-light"
                disabled={busy}
                onClick={() => {
                  dispatch({ label: 'Account week', plan: copy.plan! })
                  close()
                }}
              >
                Use in this tab
              </button>
            )}
            {copy && !equal && (
              <button
                className="wk-primary"
                disabled={busy || !plan.windows.length}
                onClick={() => setAction('save')}
              >
                {exists ? 'Replace copy' : 'Save a copy'}
              </button>
            )}
          </>
        )}
      </footer>
    </WeekDialog>
  )
}
export function WeekPage() {
  const { session, configured } = useSaas()
  const [open, setOpen] = useState(false)
  return (
    <WeekPlanner
      account={
        session ? (
          <>
            <button className="wk-light" onClick={() => setOpen(true)}>
              <Cloud size={16} />
              Account copy
            </button>
            {open && (
              <WeekAccount
                key={session.user.id}
                token={session.access_token}
                close={() => setOpen(false)}
              />
            )}
          </>
        ) : configured ? (
          <Link to="/app/account" className="wk-light">
            Sign in to save
          </Link>
        ) : null
      }
    />
  )
}
