import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, ChevronRight, Download, FileUp, LockKeyhole, X } from 'lucide-react'
import {
  MAX_LAB_BYTES,
  readSites,
  siteCSV,
  samples,
  labReview,
  policiesForSites,
  type Site,
} from '../../lib/policy-lab'
import { downloadText } from '../../lib/download'
import { useRules } from '../../lib/rules-context'
import { createPolicyBackup } from '../../lib/policy-backup'
import { catalog } from '../../lib/impact'
import type { RulesSettings } from '../../lib/rules-storage'

export function LabDialog({
  children,
  title,
  close,
}: {
  children: ReactNode
  title: string
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog className="lab-modal" aria-label={title} onCancel={close} ref={dialog}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="lab-icon" aria-label="Close dialog" onClick={close}>
          <X size={19} />
        </button>
      </header>
      {children}
    </dialog>
  )
}

export function ListEditor({
  sites,
  close,
  apply,
}: {
  sites: Site[]
  close: () => void
  apply: (sites: Site[], label: string, duplicates: number) => void
}) {
  const rules = useRules()
  const input = useRef<HTMLInputElement>(null)
  const [raw, setRaw] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [append, setAppend] = useState(false)
  const [readFailed, setReadFailed] = useState(false)
  function updateText(text: string) {
    setRaw(text)
    setReadFailed(false)
    setError('')
  }
  function rejectFile(message: string) {
    setReadFailed(true)
    setError(message)
  }
  const saved: Site[] = [
    ...(rules.mustWork ?? []).map((host) => ({ host, goal: 'allow' as const })),
    ...(rules.mustBlock ?? []).map((host) => ({ host, goal: 'block' as const })),
  ]
  async function file(value: File) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (value.size > MAX_LAB_BYTES) throw Error('Choose a list up to 256 KB.')
      updateText(new TextDecoder('utf-8', { fatal: true }).decode(await value.arrayBuffer()))
    } catch {
      rejectFile(
        'Could not read this file. Edit the text or choose a UTF-8 CSV or text file up to 256 KB.',
      )
    } finally {
      setBusy(false)
    }
  }
  function submit() {
    try {
      const parsed = readSites(raw)
      const next = append
        ? readSites(siteCSV(sites) + siteCSV(parsed.sites).split('\r\n').slice(1).join('\r\n'))
        : parsed
      apply(next.sites, 'Your list', next.duplicates + (append ? parsed.duplicates : 0))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check the file format.')
    }
  }
  return (
    <LabDialog title="Add sites" close={close}>
      <p>
        One site per line, up to 500. Add a comma and a goal to test an expectation. Use{' '}
        <b>allow</b>, <b>block</b> or <b>check</b> for a prediction only.
      </p>
      <div className="lab-tools">
        <input
          type="file"
          hidden
          ref={input}
          aria-label="Site list file"
          accept=".csv,.tsv,.txt,text/plain,text/csv"
          onChange={(e) => {
            const value = e.target.files?.[0]
            e.target.value = ''
            if (value) void file(value)
          }}
        />
        <button className="secondary-button" disabled={busy} onClick={() => input.current?.click()}>
          <FileUp size={16} />
          {busy ? 'Reading…' : 'Open CSV or text'}
        </button>
        <button
          className="lab-light"
          onClick={() =>
            downloadText('aegis-example.csv', siteCSV(readSites(samples.Developer).sites))
          }
        >
          <Download size={15} />
          Example CSV
        </button>
      </div>
      <textarea
        disabled={busy}
        value={raw}
        spellCheck={false}
        autoComplete="off"
        aria-label="Sites and goals"
        onChange={(e) => updateText(e.target.value)}
        placeholder={'api.openai.com,allow\nchatgpt.com,block\nexample.com'}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          if (e.dataTransfer.files.length) {
            e.preventDefault()
            if (e.dataTransfer.files.length === 1) void file(e.dataTransfer.files[0]!)
            else rejectFile('Edit the text or choose one file at a time.')
          }
        }}
      />
      <div className="lab-tools">
        {!!sites.length && (
          <button
            className="lab-light"
            disabled={busy}
            onClick={() => {
              setAppend(false)
              updateText(siteCSV(sites))
            }}
          >
            Edit current list
          </button>
        )}
        {!!saved.length && (
          <button className="lab-light" disabled={busy} onClick={() => updateText(siteCSV(saved))}>
            Use saved checks
          </button>
        )}
        <button
          className="lab-light"
          disabled={busy}
          onClick={() => updateText(catalog.map((c) => c.host).join('\n'))}
        >
          Use full catalog
        </button>
      </div>
      {error && (
        <p className="lab-error" role="alert">
          {error}
        </p>
      )}
      {sites.length > 0 && (
        <label className="lab-toggle">
          <input type="checkbox" checked={append} onChange={(e) => setAppend(e.target.checked)} />
          Add to the current list instead of replacing it
        </label>
      )}
      <footer>
        <small>
          <LockKeyhole size={14} />
          Only hostnames and goals enter the list. Nothing is uploaded.
        </small>
        <button
          className="primary-button"
          disabled={busy || readFailed || !raw.trim()}
          onClick={submit}
        >
          Check sites <ArrowRight size={16} />
        </button>
      </footer>
    </LabDialog>
  )
}

function candidates(base: RulesSettings, sites: Site[]) {
  try {
    return { list: policiesForSites(base, sites) }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Check conflicting goals.' }
  }
}

export function LabApproval({
  sites,
  close,
  applied,
}: {
  sites: Site[]
  close: () => void
  applied: (key: string) => void
}) {
  const rules = useRules()
  const [base] = useState(() => rules)
  const [selection] = useState(() => candidates(base, sites))
  const [review, setReview] = useState<ReturnType<typeof labReview>>()
  const [problem, setProblem] = useState('')
  const stale = createPolicyBackup(base, new Date(0)) !== createPolicyBackup(rules, new Date(0))
  function choose(id: string) {
    try {
      setProblem('')
      setReview(labReview(base, sites, id))
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not compare.')
    }
  }
  if (stale)
    return (
      <LabDialog title="Draft changed" close={close}>
        <p role="alert">Close this review and compare policies again.</p>
      </LabDialog>
    )
  const name = selection.list?.find((p) => p.id === review?.settings.activePolicyId)?.name
  return (
    <LabDialog title={review ? 'Review ' + name : 'Compare policies'} close={close}>
      {!review && (
        <>
          <p>
            Compare your goals and existing checks on both browser and desktop. A fix adds an allow
            or block exception. Your existing exceptions stay in place.
          </p>
          {(selection.error || problem) && (
            <p role="alert" className="lab-error">
              {selection.error || problem}
            </p>
          )}
          <div className="lab-options">
            {selection.list?.map((item) => (
              <div key={item.id}>
                <button disabled={!item.ready} onClick={() => choose(item.id)}>
                  <span>
                    <b>{item.name}</b>
                    {item.id === base.activePolicyId && <em>Current</em>}
                    <small>{item.coverage} browser rules</small>
                  </span>
                  <strong data-ready={item.ready}>
                    {!item.ready
                      ? 'Needs review'
                      : item.fixes
                        ? item.fixes + ' ' + (item.fixes === 1 ? 'fix' : 'fixes')
                        : 'All goals met'}
                  </strong>
                  <ChevronRight size={16} />
                </button>
                {!item.ready && (
                  <p>
                    {item.problem ||
                      'Review existing rules or overlapping goals for ' +
                        item.failed.slice(0, 3).join(', ') +
                        (item.failed.length > 3
                          ? ' and ' + (item.failed.length - 3) + ' more.'
                          : '.')}
                  </p>
                )}
              </div>
            ))}
          </div>
          <small>
            Only policies that meet every check and fit both apps can be saved. Check-only rows stay
            in the lab.
          </small>
        </>
      )}
      {review && (
        <>
          <p>
            This edit affects the draft only. Allow and block rules in the browser cover subdomains.
            Desktop adds exact entries and available www aliases. Review shared services before
            accepting a change.
          </p>
          <div className="lab-fixes">
            {review.categories.map((c) => (
              <p key={c.id}>
                {review.settings.enabledCategories[c.id] ? 'Enable' : 'Disable'} category · {c.name}
              </p>
            ))}
            {base.strictMode !== review.settings.strictMode && (
              <p>Strict mode · {review.settings.strictMode ? 'On' : 'Off'}</p>
            )}
            {review.exceptions.map((r) => (
              <p key={r.host}>
                <b>{r.rule === 'allow' ? 'Allow' : 'Block'}</b> {r.host}
              </p>
            ))}
            {review.checks.map((r) => (
              <p key={r.host}>
                Keep {r.field === 'mustWork' ? 'working' : 'blocked'} · {r.host}
              </p>
            ))}
            {!review.changed && <p>This draft already matches your selection.</p>}
          </div>
          {!!review.rows.length && (
            <details>
              <summary>Inspect {review.rows.length} affected names and aliases</summary>
              <div className="lab-fixes">
                {review.rows.map((r) => (
                  <p key={r.host}>
                    <b>{r.host}</b>
                    {r.risk === 'high' ? ' · High risk' : ''}
                    <small>
                      {(['browser', 'desktop'] as const)
                        .map(
                          (app) =>
                            app +
                            ' · ' +
                            (r[app] === undefined ? 'unchanged' : r[app] ? 'block' : 'allow'),
                        )
                        .join(' / ')}
                    </small>
                  </p>
                ))}
              </div>
            </details>
          )}
          <p>
            All saved goals pass in the browser and desktop predictions. Installed rules stay
            unchanged.
          </p>
          <footer>
            <button className="secondary-button" onClick={() => setReview(undefined)}>
              Back to policies
            </button>
            <button
              className="primary-button"
              disabled={!review.changed}
              onClick={() => {
                if (stale || !review.changed) return
                rules.replaceSettings(review.settings)
                applied(createPolicyBackup(review.settings, new Date(0)))
              }}
            >
              Approve draft
            </button>
          </footer>
        </>
      )}
    </LabDialog>
  )
}
