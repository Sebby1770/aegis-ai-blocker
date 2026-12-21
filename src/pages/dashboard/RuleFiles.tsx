import { useLayoutEffect, useRef, useState } from 'react'
import { Download, Files, FileCheck2 } from 'lucide-react'
import { exportLabels, resolveRules, type ExportFormat } from '../../lib/blocklists'
import { type RulesSettings } from '../../lib/rules-storage'
import { fileSummary, matchFiles, type FileResult, type Inventory } from '../../lib/rule-files'
import { buildInventory, kitFormats } from '../../lib/export-kit'
import { verifyInventory, ExportChanged } from '../../lib/verified-export'
import { downloadText } from '../../lib/download'
import { createPolicyBackup } from '../../lib/policy-backup'
import './rule-files.css'

type Props = {
  settings: RulesSettings
  account?: { id: string; token: string }
  formats?: ExportFormat[]
}
const verdict = {
  match: 'Matches',
  duplicate: 'Duplicate match',
  differs: 'No matching file',
  unreadable: 'Could not read file',
}
export function RuleFiles({ settings, account, formats = kitFormats }: Props) {
  const key = createPolicyBackup(settings, new Date(0)) + formats.join(',') + (account?.id ?? '')
  return <ReviewFiles key={key} settings={settings} account={account} formats={formats} />
}
function ReviewFiles({ settings, account, formats = kitFormats }: Props) {
  const [result, setResult] = useState<{
    checks: FileResult[]
    inventory: Inventory
    names: string[]
    token?: string
  }>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController>(null)
  useLayoutEffect(
    () => () => {
      request.current?.abort()
    },
    [account?.token],
  )
  const review = result?.token === account?.token ? result : undefined
  async function check(files: File[]) {
    if (busy) return
    setResult(undefined)
    if (files.length < 1 || files.length > 12) {
      setMessage('Choose 1 to 12 files at once.')
      return
    }
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setMessage('')
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
      const rules = resolveRules(settings)
      const inventory = account
        ? await verifyInventory(account.id, settings, account.token, signal)
        : await buildInventory(rules)
      const checks = await matchFiles(files, rules, inventory, formats, signal)
      setResult({ inventory, checks, names: files.map((f) => f.name), token: account?.token })
    } catch (err) {
      setMessage(
        err instanceof ExportChanged
          ? 'Account rules differ from this review. Refresh your saved policy.'
          : 'Could not verify the rules. Check your access and try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="rule-files">
      <summary>
        <FileCheck2 size={17} /> Check multiple rule files
      </summary>
      <p>
        Choose up to 12 files. Aegis identifies matching formats by their content, even after
        renaming.{' '}
        {formats.length
          ? 'For ZIPs, use the exact ' +
            formats.length +
            '-format selection' +
            (formats === kitFormats ? ' from the full kit.' : ' above.')
          : 'Select formats above to check a ZIP.'}
      </p>
      <p>
        {account
          ? 'Aegis requests checksums for this saved policy from your account. The files and filenames stay on this device.'
          : 'Files stay on this device and are checked against your draft.'}{' '}
        A match confirms file contents only. Review your site checks separately.
      </p>
      <input
        hidden
        type="file"
        multiple
        ref={input}
        aria-label="Rule files to verify"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) void check(files)
        }}
      />
      <button
        type="button"
        className="secondary-button"
        onClick={() => input.current?.click()}
        disabled={busy}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void check(Array.from(e.dataTransfer.files))
        }}
      >
        <Files size={16} />
        {busy ? 'Checking files…' : 'Choose or drop files'}
      </button>
      {message && <p role="alert">{message}</p>}
      {review && (
        <>
          <div role="status">
            <b>
              {review.checks.filter((c) => c.format).length} of {review.checks.length} files match
            </b>
            {review.checks.map(({ index, state, format }) => (
              <div key={index} className="rf-entry">
                <bdi>{review.names[index]}</bdi>
                <span data-match={!!format}>
                  {format && (format === 'zip' ? 'ZIP' : exportLabels[format]) + ' · '}
                  {verdict[state]}
                </span>
              </div>
            ))}
          </div>
          <p>
            A changed selection, a different catalog or a single extra byte can cause a mismatch.
            The summary excludes filenames, site names and fingerprints.
          </p>
          <button
            type="button"
            className="secondary-button"
            onClick={() =>
              downloadText(
                'aegis-file-review.json',
                JSON.stringify(fileSummary(review.checks, review.inventory, formats), null, 2),
              )
            }
          >
            <Download size={16} />
            File summary
          </button>
          <button type="button" className="secondary-button" onClick={() => setResult(undefined)}>
            Clear results
          </button>
        </>
      )}
    </details>
  )
}
