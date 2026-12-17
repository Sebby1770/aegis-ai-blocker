import { ExportKit } from './ExportKit'
import { guest } from '../../lib/workspace'
import { sharingCopy, compileImpact } from '../../lib/impact'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Bookmark, Cloud, Download, HardDrive, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Link } from '../../components/Link'
import { verifiedExport, ExportChanged } from '../../lib/verified-export'
import { downloadText } from '../../lib/download'
import { exportLabels, extensionForFormat } from '../../lib/blocklists'
import { parsePolicyBackup, type PolicyImport } from '../../lib/policy-backup'
import {
  accessLibrary,
  libraryLimit,
  LibraryError,
  prepareSave,
  type LibraryChange,
  type LibraryEntry,
  loadCopy,
} from '../../lib/policy-library'
import { policies } from '../../lib/policies'
import { useRules } from '../../lib/rules-context'
import { useSaas } from '../../lib/saas-context'
import { RestorePreview } from './PolicyBackup'
import './policy-workspace.css'
import './library.css'

export function Library() {
  const [account, setAccount] = useState(false)
  const { session, configured } = useSaas()

  return (
    <>
      <header className="topbar library-header">
        <div>
          <h1>Saved policies</h1>
          <p className="topbar-copy">
            Keep a copy before changing your rules, or switch between setups.
          </p>
        </div>
        <div className="library-location" role="group" aria-label="Save location">
          <button type="button" aria-pressed={!account} onClick={() => setAccount(false)}>
            <HardDrive size={16} />
            {guest ? 'Guest session' : 'This browser'}
          </button>
          <button
            type="button"
            disabled={guest}
            aria-pressed={account}
            onClick={() => setAccount(true)}
          >
            <Cloud size={16} />
            Account
          </button>
        </div>
      </header>
      {account && !session ? (
        <section className="panel library-empty">
          <Cloud size={30} />
          <h2>
            {configured ? 'Access policies across browsers' : 'Account storage is unavailable here'}
          </h2>
          <p>
            {configured
              ? 'Sign in to save and restore policies from your account.'
              : 'Save in this browser or download a settings file from Exports.'}
          </p>
          <Link className="secondary-button" to={configured ? '/app/account' : '/app/blocklists'}>
            {configured ? 'Sign in' : 'Open exports'}
          </Link>
        </section>
      ) : (
        <PolicyList
          key={account ? session?.user.id : 'browser'}
          token={account && session ? session.access_token : null}
        />
      )}
    </>
  )
}

type Review = { id: string; policy: PolicyImport } | { id: string; deleting: true }

type Mutation = { change: LibraryChange; approval?: string }

function PolicyList({ token }: { token: string | null }) {
  const rules = useRules()
  const { licensed, showToast, userEmail } = useSaas()
  const [baseline, setBaseline] = useState<{
    id: string
    name: string
    settings: PolicyImport['settings']
  }>()
  const [name, setName] = useState('')
  const [approvedCopy, setApprovedCopy] = useState('')
  const sharedFields = JSON.stringify([name.trim(), sharingCopy(rules)])
  const consent = approvedCopy === sharedFields
  const [entries, setEntries] = useState<LibraryEntry[]>([])
  const [review, setReview] = useState<Review | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [failedChange, setFailedChange] = useState<Mutation>()
  // A retry must reuse the original request ID and exactly the fields still approved.
  const canRetry =
    !token ||
    failedChange?.change.action !== 'save' ||
    (consent && failedChange.approval === approvedCopy)
  const controller = useRef<AbortController | null>(null)
  const checkGuard = useRef<AbortController | null>(null)
  const checks = JSON.stringify([rules.mustWork ?? [], rules.mustBlock ?? []])
  useLayoutEffect(() => {
    // Undo and redo can change private checks during a download without changing its ETag.
    const current = new AbortController()
    checkGuard.current = current
    return () => current.abort()
  }, [checks])

  // Account copies never own private checks. Apply the latest ones at render time,
  // even if the draft changed while loading a review or its comparison baseline.
  function withChecks(settings: PolicyImport['settings']) {
    return token ? { ...settings, mustWork: rules.mustWork, mustBlock: rules.mustBlock } : settings
  }
  const reviewed =
    review && 'policy' in review
      ? {
          id: review.id,
          policy: { ...review.policy, settings: withChecks(review.policy.settings) },
        }
      : review
  const compared = baseline && { ...baseline, settings: withChecks(baseline.settings) }

  const current =
    policies.find((policy) => policy.id === rules.activePolicyId)?.name ?? 'Custom policy'

  const run = useCallback(
    async (mutation?: Mutation) => {
      const change = mutation?.change
      controller.current?.abort()
      const request = new AbortController()
      controller.current = request
      setBusy(true)
      setError('')
      const timer = window.setTimeout(() => request.abort(), 15000)
      try {
        const next = await accessLibrary(token, request.signal, change)
        if (controller.current !== request) return
        setEntries(next)
        setBaseline(undefined)
        setReview(null)
        setFailedChange(undefined)
        if (change) {
          if (change.action === 'save') {
            setName('')
            setApprovedCopy('')
          }
          showToast(change.action === 'save' ? 'Policy saved' : 'Saved copy deleted')
        }
      } catch (cause) {
        if (controller.current !== request) return
        setFailedChange(mutation)
        setError(
          cause instanceof LibraryError
            ? cause.message
            : 'Could not reach your library. Check your connection and retry.',
        )
      } finally {
        clearTimeout(timer)
        if (controller.current === request) setBusy(false)
      }
    },
    [token, showToast],
  )

  useEffect(() => {
    const start = window.setTimeout(() => void run(), 0)
    return () => {
      clearTimeout(start)
      controller.current?.abort()
      controller.current = null
    }
  }, [run])

  function save(event: FormEvent) {
    event.preventDefault()
    if (busy || failedChange || !name.trim() || (token && !consent)) return
    try {
      void run({
        change: prepareSave(name, token ? sharingCopy(rules) : rules),
        approval: token ? approvedCopy : undefined,
      })
    } catch {
      setError(
        'Could not create a restorable copy. Check the size of your exceptions and try again.',
      )
    }
  }

  async function preview(entry: LibraryEntry, compare = false) {
    const request = new AbortController()
    controller.current?.abort()
    controller.current = request
    setBusy(true)
    setError('')
    try {
      const backup = await loadCopy(
        entry,
        token,
        AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
      )
      if (controller.current !== request) return
      const policy = parsePolicyBackup(JSON.stringify(backup))
      if (compare) setBaseline({ id: entry.id, name: entry.name, settings: policy.settings })
      else {
        setBaseline(undefined)
        setReview({ id: entry.id, policy })
      }
    } catch (cause) {
      if (controller.current === request)
        setError(
          cause instanceof LibraryError
            ? cause.message
            : 'Could not open this copy. Your settings are unchanged.',
        )
    } finally {
      if (controller.current === request) setBusy(false)
    }
  }

  async function exportSaved(entry: LibraryEntry, policy: PolicyImport) {
    const guard = checkGuard.current
    if (!token || busy || !guard) return
    if (
      compileImpact(policy.settings)
        .check(policy.settings.exportFormat)
        .some((c) => c.verdict !== 'pass')
    ) {
      setError(
        'Your local requirements conflict with this copy or cannot be confirmed for its format. Review in Impact before exporting.',
      )
      return
    }
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setError('')
    try {
      const format = policy.settings.exportFormat
      const signal = AbortSignal.any([request.signal, guard.signal, AbortSignal.timeout(15000)])
      const contents = await verifiedExport(entry.id, policy.settings, token, signal)
      signal.throwIfAborted()
      if (controller.current !== request) return
      downloadText('aegis-' + format + '.' + extensionForFormat(format), contents)
      showToast('File verified against the reviewed policy')
    } catch (error) {
      if (request.signal.aborted || controller.current !== request) return
      setError(
        guard.signal.aborted
          ? 'Local checks changed. Review the copy again before downloading.'
          : error instanceof ExportChanged
            ? 'The download differs from your review. Refresh the app and review this copy again.'
            : 'Download failed. Refresh your library and check your license before trying again.',
      )
    } finally {
      if (controller.current === request) setBusy(false)
    }
  }

  return (
    <div className="policy-library">
      <section className="library-composer" aria-label="Save current policy">
        <div>
          <p>Current policy</p>
          <h2>{current}</h2>
          <p>
            {rules.activeDomains.length} block rules ·{' '}
            {rules.allowDomains.length + rules.blockDomains.length} exceptions
          </p>
        </div>
        <form onSubmit={save}>
          <label htmlFor="save-policy">Name this copy</label>
          <div>
            <input
              id="save-policy"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Study days"
              maxLength={80}
              required
              disabled={busy || !!failedChange}
            />
            <button
              className="primary-button"
              type="submit"
              disabled={busy || !name.trim() || !!failedChange || (!!token && !consent)}
            >
              <Plus size={16} />
              Save
            </button>
          </div>
          <p>
            {token
              ? 'Saves settings and domain exceptions to ' + userEmail + '.'
              : guest
                ? 'Temporary copies disappear on reload or exit.'
                : 'Saved here until you clear this browser’s site data.'}{' '}
            Keeps the latest {libraryLimit} copies.
          </p>
          {token && (
            <>
              <details className="sharing-fields">
                <summary>Preview settings shared with your account</summary>
                <pre>{JSON.stringify(sharingCopy(rules), null, 2)}</pre>
              </details>
              <label className="sharing-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setApprovedCopy(e.target.checked ? sharedFields : '')}
                />{' '}
                Save the name, preferences and exceptions shown above. Checks stay local.
              </label>
            </>
          )}
        </form>
      </section>
      <section className="panel library-list" aria-label="Saved copies" aria-busy={busy}>
        <header>
          <h2>{token ? 'Account copies' : 'Browser copies'}</h2>
          <button
            className="library-icon"
            type="button"
            aria-label="Refresh saved policies"
            disabled={busy}
            onClick={() => void run()}
          >
            <RefreshCw size={16} />
          </button>
        </header>
        {error && (
          <div className="library-error" role="alert">
            {error}
            {!canRetry && ' Review and approve the original fields again, or reload copies.'}
            <button
              type="button"
              disabled={busy || !canRetry}
              onClick={() => canRetry && void run(failedChange)}
            >
              Retry
            </button>
            {failedChange && (
              <button type="button" disabled={busy} onClick={() => void run()}>
                Reload copies
              </button>
            )}
          </div>
        )}
        {busy && (
          <p className="library-progress" role="status">
            Updating library…
          </p>
        )}
        {!busy && !error && entries.length === 0 && (
          <div className="library-empty">
            <Bookmark size={26} />
            <h3>No saved policies yet</h3>
            <p>Name your current policy above to save your first copy.</p>
          </div>
        )}
        {entries.map((entry) => {
          const selected = reviewed?.id === entry.id ? reviewed : null
          return (
            <article className="library-item" key={entry.id}>
              <div className="library-row">
                <div>
                  <h3>{entry.name}</h3>
                  <time dateTime={entry.createdAt}>
                    {new Date(entry.createdAt).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                </div>
                <button
                  type="button"
                  className="secondary-button"
                  aria-expanded={!!selected && 'policy' in selected}
                  disabled={busy}
                  onClick={() =>
                    selected && 'policy' in selected ? setReview(null) : preview(entry)
                  }
                >
                  {selected && 'policy' in selected ? 'Close' : 'Review'}
                </button>
                <button
                  className="library-icon"
                  type="button"
                  aria-label={'Delete ' + entry.name}
                  disabled={busy}
                  onClick={() => setReview({ id: entry.id, deleting: true })}
                >
                  <Trash2 size={17} />
                </button>
              </div>
              {selected && 'policy' in selected && (
                <fieldset disabled={busy}>
                  {entries.length > 1 && (
                    <label className="library-compare">
                      Compare this copy with
                      <select
                        aria-label="Compare this copy with"
                        value={baseline?.id ?? ''}
                        onChange={(e) => {
                          const other = entries.find((item) => item.id === e.target.value)
                          if (other) void preview(other, true)
                          else setBaseline(undefined)
                        }}
                      >
                        <option value="">Current draft</option>
                        {entries
                          .filter((item) => item.id !== entry.id)
                          .map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} · {new Date(item.createdAt).toLocaleString()}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  <RestorePreview
                    baseline={compared}
                    pending={selected.policy}
                    cancel={() => setReview(null)}
                    restore={() => {
                      rules.replaceSettings(selected.policy.settings)
                      setReview(null)
                      showToast('Policy restored in this browser')
                    }}
                  />
                  {token && licensed && (
                    <button
                      type="button"
                      className="secondary-button library-export"
                      onClick={() => void exportSaved(entry, selected.policy)}
                    >
                      <Download size={15} />
                      Download {exportLabels[selected.policy.settings.exportFormat]}
                    </button>
                  )}
                  {token && licensed && <ExportKit settings={selected.policy.settings} account={{token,id:entry.id}}/>}
                </fieldset>
              )}
              {selected && 'deleting' in selected && (
                <div className="library-confirm">
                  <p>Delete this saved copy? Your current rules will stay in place.</p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run({ change: { action: 'delete', id: entry.id } })}
                  >
                    Delete copy
                  </button>
                  <button type="button" disabled={busy} onClick={() => setReview(null)}>
                    Cancel
                  </button>
                </div>
              )}
            </article>
          )
        })}
      </section>
      <p className="library-foot">
        Moving a policy with a file? <Link to="/app/blocklists">Import or download settings</Link>
      </p>
    </div>
  )
}
