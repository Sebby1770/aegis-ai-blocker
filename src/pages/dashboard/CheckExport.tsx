import { useRef, useState } from 'react'
import { FileCheck2 } from 'lucide-react'
import { compareExport } from '../../lib/file-digest'

type Comparison = Awaited<ReturnType<typeof compareExport>>

export function CheckExport({ text, label }: { text: string; label: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [comparison, setComparison] = useState<Comparison>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function verify(file: File) {
    setBusy(true)
    setComparison(undefined)
    setError('')
    try {
      setComparison(await compareExport(file, text))
    } catch {
      setError(
        'Could not compare these files. Open Aegis over HTTPS or localhost and choose a readable file.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="check-export">
      <summary>Check a downloaded file</summary>
      <p>
        Compare a {label} file with this draft. The file stays on this device. Even a change in line
        endings will give a different result.
      </p>
      <input
        hidden
        ref={input}
        type="file"
        aria-label="Downloaded rules file"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void verify(file)
        }}
      />
      <button
        type="button"
        className="secondary-button"
        onClick={() => input.current?.click()}
        disabled={busy}
      >
        <FileCheck2 size={16} />
        {busy ? 'Checking…' : 'Choose rules file'}
      </button>
      {error && <p role="alert">{error}</p>}
      {comparison && (
        <div role="status" data-match={comparison.match}>
          <strong>
            {comparison.match
              ? 'The file matches this draft.'
              : 'The file differs from this draft.'}
          </strong>
          {!comparison.match && (
            <p>Check the selected format, pack version and exceptions before importing it.</p>
          )}
          <p>Expected {comparison.expectedBytes.toLocaleString()} bytes · SHA-256</p>
          <code>{comparison.expected}</code>
          {!comparison.match && comparison.actual && (
            <>
              <p>Selected file · SHA-256</p>
              <code>{comparison.actual}</code>
            </>
          )}
        </div>
      )}
    </details>
  )
}
