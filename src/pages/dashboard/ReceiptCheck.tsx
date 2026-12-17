import { useEffect, useState, useRef } from 'react'
import { CircleCheck, FileSearch, TriangleAlert, X } from 'lucide-react'
import type { Destination } from '../../lib/guided-setup'
import type { RulesSettings } from '../../lib/rules-storage'
import {
  compareReceipt,
  expectedReceipt,
  MAX_RECEIPT_BYTES,
  readReceipt,
  type Receipt,
} from '../../lib/receipt'

const results = {
  match: 'The rule fingerprints match. This file describes one point in time.',
  'wrong-device':
    'This receipt is for a different app. Choose a receipt from the selected destination.',
  'different-pack':
    'Different catalog. Update both apps to the same rule pack and repeat the comparison.',
  'different-rules':
    'Different rules. Check the imported policy, exceptions, schedule, focus session, temporary pass and any active pause. Reapply if needed, then save a new receipt.',
  stale:
    'The rules matched when checked. This receipt is at least ten minutes old. Save a new receipt to compare again.',
  future:
    'This check is dated in the future. Check the clock on both devices and save a new receipt.',
}

export function ReceiptCheck({
  settings,
  target,
}: {
  settings: RulesSettings
  target: Destination
}) {
  const [receipt, setReceipt] = useState<Receipt>()
  const [expected, setExpected] = useState<Awaited<ReturnType<typeof expectedReceipt>>>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now)
  const sequence = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!receipt) return
    const tick = () => setNow(Date.now())
    const timer = window.setInterval(tick, 1000)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [receipt])
  function clear() {
    sequence.current++
    setReceipt(undefined)
    setExpected(undefined)
    setBusy(false)
    setError('')
  }
  async function compare(file: File) {
    clear()
    const current = sequence.current
    setBusy(true)
    try {
      if (file.size > MAX_RECEIPT_BYTES) throw new Error('Choose a receipt up to 4 KB.')
      const loaded = readReceipt(await file.text())
      if (Date.parse(loaded.checkedAt) > Date.now()) throw new Error(results.future)
      const desired = await expectedReceipt(settings, target)
      if (current !== sequence.current) return
      setNow(Date.now())
      setExpected(desired)
      setReceipt(loaded)
    } catch (err) {
      if (current === sequence.current)
        setError(err instanceof Error ? err.message : 'Unable to read that file.')
    } finally {
      if (current === sequence.current) setBusy(false)
    }
  }
  const result = receipt && expected && compareReceipt(receipt, target, expected, now)
  return (
    <section className="guide-receipt">
      <h3>Compare a receipt</h3>
      <p>
        {target === 'browser'
          ? 'In the extension, open Import a policy or view proof and choose Save local receipt.'
          : 'In the desktop app, open Recovery and choose Save receipt.'}
      </p>
      <input
        type="file"
        hidden
        aria-label="Local receipt file"
        ref={input}
        accept="application/json,.json"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void compare(file)
        }}
      />
      <button
        type="button"
        className="guide-upload"
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const file = e.dataTransfer.files[0]
          if (file) void compare(file)
        }}
      >
        <FileSearch size={21} />
        {busy ? 'Comparing…' : 'Choose or drop a receipt'}
      </button>
      {error && (
        <p className="guide-warning" role="alert">
          {error}
        </p>
      )}
      {receipt && result && (
        <div role="status" className="guide-result" data-match={result === 'match'}>
          <button className="guide-clear" type="button" aria-label="Clear receipt" onClick={clear}>
            <X size={17} />
          </button>
          <strong>
            {result === 'match' ? <CircleCheck size={18} /> : <TriangleAlert size={18} />}{' '}
            {result === 'match' ? 'Rules matched at readback' : 'Review needed'}
          </strong>
          <p>{results[result]}</p>
          <small>
            {'revision' in receipt ? 'Browser · Revision ' + receipt.revision : 'Desktop'} ·{' '}
            {new Date(receipt.checkedAt).toLocaleString()}
          </small>
          {result !== 'wrong-device' && (
            <details>
              <summary>Compare fingerprints</summary>
              Expected <code>{expected?.digest}</code>Recorded <code>{receipt.digest}</code>
            </details>
          )}
        </div>
      )}
      <small>
        Files stay in this tab. Receipts are unsigned snapshots. They cannot prove current
        protection, device identity or connectivity. Focus sessions, passes, schedules and pauses can change
        the result.
      </small>
    </section>
  )
}
