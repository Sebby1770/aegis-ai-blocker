import {RuleFiles} from './RuleFiles'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArchiveRestore,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileCheck2,
  Globe2,
  Laptop,
  LockKeyhole,
  MonitorSmartphone,
  Plus,
  Smartphone,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import {
  appLabel,
  devicePlan,
  deviceReport,
  evaluate,
  fingerprints,
  loadReceipts,
  receiptLimit,
  resultLabel,
  type Expected,
  type RecordItem,
} from '../../lib/device-checks'
import { useRules } from '../../lib/rules-context'
import { policies } from '../../lib/policies'
import { rulePack } from '../../lib/blocklists'
import { createPolicyBackup } from '../../lib/policy-backup'
import { downloadText } from '../../lib/download'
import { PolicyTransfer } from './PolicyTransfer'
import { ComparePolicies } from './ComparePolicies'
import type { Link as DashboardLink } from '../../components/Link'
import './devices.css'

const destinations = {
  browser: {
    Icon: Globe2,
    tag: 'Chrome, Edge & Brave',
    unit: 'block rules',
    install:
      'End temporary passes and focus sessions, turn off scheduling and open Import a policy or view proof. Review the file before applying it.',
    check: 'Choose Save local receipt in the extension.',
  },
  desktop: {
    Icon: Laptop,
    tag: 'macOS & Windows',
    unit: 'exact entries',
    install:
      'In Library, select Import policy JSON. Review changes, apply them and approve the system prompt.',
    check: 'Choose Recovery → Save receipt in the desktop app.',
  },
}

const guidance = {
  match: 'The rule fingerprints matched at readback. Test important sites separately.',
  'different-pack': 'Check for catalog updates on both devices and save a new receipt.',
  'different-rules':
    'Check exceptions, temporary passes, schedules and pauses. Reapply the reviewed policy and read the rules back again.',
  stale:
    'The rules matched at readback. This check is at least ten minutes old. Choose a new receipt.',
  future: 'The file is dated in the future. Check both device clocks and save another receipt.',
  unavailable:
    'The app could not calculate a fingerprint. Check transfer limits and open Aegis in a secure browser.',
  'wrong-device': 'Select the corresponding app.',
}

export function DeviceCenter({
  Link,
  compareFirst = false,
}: {
  Link?: typeof DashboardLink
  compareFirst?: boolean
}) {
  const rules = useRules()
  const [records, setRecords] = useState<RecordItem[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<'devices' | 'compare'>(compareFirst ? 'compare' : 'devices')
  const [now, setNow] = useState(Date.now)
  const input = useRef<HTMLInputElement>(null)
  const lock = useRef(false)
  const [done, setDone] = useState<{ key: string; expected: Expected }>()
  const key = useMemo(() => createPolicyBackup(rules, new Date(0)), [rules])
  const plans = useMemo(() => devicePlan(rules), [rules])
  const ready = plans.filter((p) => p.ready)
  const current = policies.find((p) => p.id === rules.activePolicyId)?.name ?? 'Custom policy'
  const expected = done?.key === key ? done.expected : null
  const matches = expected
    ? records.filter((r) => evaluate(r, expected, now) === 'match').length
    : 0
  useEffect(() => {
    if (!records.length) return
    let active = true
    void fingerprints(rules).then((value) => {
      if (active) setDone({ key, expected: value })
    })
    return () => {
      active = false
    }
  }, [key, rules, records.length])
  useEffect(() => {
    if (!records.length) return
    function tick() {
      setNow(Date.now())
    }
    const timer = window.setInterval(tick, 1000)
    window.addEventListener('focus', tick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [records.length])
  async function ingest(files: FileList) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const result = await loadReceipts(records, Array.from(files))
      setRecords(result.records)
      setNow(Date.now())
      setMessage(
        [
          result.added ? result.added + ' added' : '',
          result.invalid ? result.invalid + ' invalid or over 4 KB' : '',
          result.duplicates ? result.duplicates + ' already here' : '',
          result.overflow ? 'Limit reached. Remove a receipt before adding more.' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      )
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not read the files.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <div className="device-center">
      <header className="topbar">
        <div>
          <h1>Device center</h1>
          <p className="topbar-copy">Move your draft to an app and compare what it installed.</p>
        </div>
        {Link && (
          <Link to="/install" className="secondary-button">
            Get the apps <ArrowUpRight size={16} />
          </Link>
        )}
      </header>
      <nav className="dc-tabs" aria-label="Device tools">
        <button aria-pressed={view === 'devices'} onClick={() => setView('devices')}>
          <MonitorSmartphone size={16} />
          Set up & verify
        </button>
        <button aria-pressed={view === 'compare'} onClick={() => setView('compare')}>
          <ArchiveRestore size={16} />
          Compare policies
        </button>
      </nav>
      <div hidden={view !== 'devices'}>
        <section className="dc-board">
          <div className="dc-hero">
            <span className="dc-label">
              <LockKeyhole size={14} />
              Local review
            </span>
            <h2>{current}</h2>
            <p>
              {ready.length === plans.length
                ? 'Ready to transfer to browser and desktop.'
                : ready.length === 1
                  ? appLabel[ready[0]!.target] + ' is ready for transfer.'
                  : 'Review both apps before transferring.'}{' '}
              Installation requires your approval.
            </p>
            <div className="dc-stats">
              <div>
                <b>{plans[0]!.checks.length}</b>Site checks
              </div>
              <div>
                <b>{rules.allowDomains.length + rules.blockDomains.length}</b>Exceptions
              </div>
              <div>
                <b>
                  {records.length && !expected ? '–' : matches} / {records.length}
                </b>
                Fresh matches
              </div>
            </div>
          </div>
          <div className="dc-drop">
            <input
              type="file"
              multiple
              hidden
              ref={input}
              aria-label="Browser and desktop receipts"
              accept=".json,application/json"
              onChange={(e) => {
                if (e.target.files?.length) void ingest(e.target.files)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => input.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                void ingest(e.dataTransfer.files)
              }}
            >
              <span>
                <FileCheck2 size={23} />
              </span>
              <strong>{busy ? 'Reading receipts…' : 'Choose or drop receipts'}</strong>
              <small>Browser or desktop JSON · up to {receiptLimit} files</small>
            </button>
            <p role="status">
              {message || 'Files stay in memory. Close this tab or clear them to remove them.'}
            </p>
          </div>
        </section>
        {records.length > 0 && (
          <section className="dc-history dc-panel">
            <div className="dc-row">
              <h2>Receipt comparison</h2>
              <div className="dc-actions">
                <button
                  type="button"
                  disabled={!expected || busy}
                  onClick={() =>
                    expected &&
                    downloadText(
                      'aegis-device-review.json',
                      JSON.stringify(deviceReport(records, expected, rules, Date.now()), null, 2),
                    )
                  }
                >
                  <Download size={15} />
                  Save summary
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setRecords([])
                    setDone(undefined)
                    setMessage('')
                  }}
                >
                  <Trash2 size={15} />
                  Clear all
                </button>
              </div>
            </div>
            <p>
              Compared with your current draft. Receipts are unsigned snapshots. They cannot prove
              live protection or identify unique devices. The summary excludes site names,
              timestamps and fingerprints.
            </p>
            <div className="dc-receipts">
              {records.map((item, i) => {
                const { receipt, target } = item
                const result = expected && evaluate(item, expected, now)
                const Icon = destinations[target].Icon
                return (
                  <div className="dc-entry" key={item.key}>
                    <details>
                      <summary>
                        <Icon size={20} />
                        <span>
                          {appLabel[target]}
                          <small>
                            {new Date(receipt.checkedAt).toLocaleString()}
                            {'revision' in receipt ? ' · Rev. ' + receipt.revision : ''}
                          </small>
                        </span>
                        <b data-state={result === 'match' ? 'ok' : 'attention'}>
                          {result ? resultLabel[result] : 'Checking…'}
                        </b>
                        <ChevronDown size={15} />
                      </summary>
                      {result && (
                        <div className="dc-evidence">
                          <p>{guidance[result]}</p>
                          <small>
                            Recorded · {receipt.packVersion} · {receipt.kind}
                          </small>
                          <code>{receipt.digest}</code>
                          <small>Expected · {rulePack.version}</small>
                          <code>{expected?.[target]?.digest ?? 'Unavailable'}</code>
                        </div>
                      )}
                    </details>
                    <button
                      aria-label={'Remove receipt ' + (i + 1)}
                      disabled={busy}
                      onClick={() => {
                        setRecords(records.filter((r) => item !== r))
                        setMessage('')
                      }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        )}
        <RuleFiles settings={rules}/>
        <div className="dc-section">
          <h2>Choose an app</h2>
          <span>Catalog {rulePack.version}</span>
        </div>
        <div className="dc-cards">
          {plans.map((plan) => {
            const { target } = plan
            const { Icon, tag, unit, install, check } = destinations[target]
            return (
              <article className="dc-panel dc-app" key={target}>
                <div className="dc-symbol">
                  <Icon size={23} />
                </div>
                <h3>{appLabel[target]}</h3>
                <p>{tag}</p>
                <strong>
                  {plan.count} {unit}
                </strong>
                <span className="dc-chip" data-state={plan.ready ? 'ok' : 'attention'}>
                  {plan.ready ? <CheckCircle2 size={15} /> : <TriangleAlert size={15} />}
                  {plan.ready
                    ? 'Ready to transfer'
                    : plan.problem
                      ? 'Transfer limit'
                      : plan.conflicts.length +
                        ' site ' +
                        (plan.conflicts.length === 1 ? 'conflict' : 'conflicts')}
                </span>
                <details>
                  <summary>
                    {plan.ready ? 'Transfer steps' : 'Review issues'}
                    <Plus size={16} />
                  </summary>
                  {plan.problem && <p>{plan.problem}</p>}
                  {plan.conflicts.map((c, i) => (
                    <p key={i}>
                      <b>{c.host}</b> · {c.reason}
                    </p>
                  ))}
                  {plan.ready ? (
                    <>
                      <p>{install}</p>
                      <p>{check}</p>
                    </>
                  ) : Link ? (
                    <Link to="/app/planner">Review in Planner</Link>
                  ) : (
                    <p>Use Planner to revise the draft.</p>
                  )}
                </details>
              </article>
            )
          })}
          <article className="dc-panel dc-app">
            <div className="dc-symbol">
              <Smartphone size={23} />
            </div>
            <h3>Safari</h3>
            <p>iPhone & iPad · Preview</p>
            <strong>{plans[0]!.count} block rules</strong>
            <span className="dc-chip" data-state="manual">
              <Check size={15} />
              Check on device
            </span>
            <details>
              <summary>
                Safari instructions
                <Plus size={16} />
              </summary>
              <p>
                Use a signed iOS preview with shared storage enabled. Import the policy in Aegis for
                iOS. Review your site checks. Enable Aegis in Safari’s extension settings and apply
                the policy in Aegis.
              </p>
              <p>
                Safari covers web requests in Safari only. Check its status on the device. This view
                accepts browser extension and desktop receipts.
              </p>
            </details>
          </article>
        </div>
        <section className="dc-panel dc-row dc-send">
          <div>
            <h3>Private policy file</h3>
            <p>
              Includes site checks and exceptions. Only send it to a trusted device.{' '}
              {ready.length === 1 ? 'Use it only for the app marked ready.' : ''}
            </p>
          </div>
          {ready.length ? (
            <PolicyTransfer key={key} settings={rules} />
          ) : (
            <span>Resolve the issues above first.</span>
          )}
        </section>
      </div>
      <div hidden={view !== 'compare'}>
        <ComparePolicies />
      </div>
    </div>
  )
}
