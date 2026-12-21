import { buildKit } from '../../lib/export-kit'
import { RuleFiles } from './RuleFiles'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Archive, Download } from 'lucide-react'
import { exportLabels, resolveRules, type ExportFormat } from '../../lib/blocklists'
import { compileImpact, destinations } from '../../lib/impact'
import { downloadBlob } from '../../lib/download'
import type { RulesSettings } from '../../lib/rules-storage'
import { ExportChanged, verifiedKit } from '../../lib/verified-export'
import './export-kit.css'

type Source = { settings: RulesSettings; account?: { token: string; id: string } }
const formats = Object.keys(exportLabels) as ExportFormat[]
export function ExportKit({ settings, account }: Source) {
  const [open, setOpen] = useState(false)
  const [excluded, setExcluded] = useState<ExportFormat[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const request = useRef<AbortController | null>(null)
  // An undo, a different account or a restored draft invalidates a download.
  const revision = JSON.stringify([
    settings.enabledCategories,
    settings.strictMode,
    settings.allowDomains,
    settings.blockDomains,
    settings.mustWork,
    settings.mustBlock,
  ])
  useLayoutEffect(() => {
    return () => {
      request.current?.abort()
    }
  }, [revision, account?.token, account?.id])
  const choices = useMemo(() => {
    if (!open) return []
    const impact = compileImpact(settings)
    return formats.map((format) => {
      const checks = impact.check(format)
      const conflicts = checks.filter((c) => c.verdict === 'conflict').length
      const unsupported = checks.filter((c) => c.verdict === 'unsupported').length
      return { format, conflicts, unsupported, eligible: !conflicts && !unsupported }
    })
  }, [settings, open])
  const selected = choices
    .filter((c) => c.eligible && !excluded.includes(c.format))
    .map((c) => c.format)
  async function download() {
    if (busy || !selected.length) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setStatus('')
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
      const data = account
        ? await verifiedKit(account.id, settings, account.token, signal, selected)
        : (await buildKit(resolveRules(settings), selected)).bytes.buffer
      signal.throwIfAborted()
      downloadBlob('aegis-rules.zip', new Blob([data], { type: 'application/zip' }))
      setStatus(
        (account ? 'Verified and downloaded ' : 'Downloaded ') +
          selected.length +
          ' rule ' +
          (selected.length === 1 ? 'file' : 'files') +
          ' with checksums.',
      )
    } catch (error) {
      setStatus(
        controller.signal.aborted
          ? 'The draft or account changed. Review the formats again.'
          : error instanceof ExportChanged
            ? 'The server copy differs from your review. Refresh before trying again.'
            : 'The ZIP could not be prepared. Check your connection and retry.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="export-kit" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <Archive size={17} /> Download multiple formats
      </summary>
      {open && (
        <>
          <p>
            Choose formats for one ZIP with a file list and SHA-256 checksums. The rules include
            your exceptions. Your private site checks stay out of the archive.
          </p>
          <fieldset disabled={busy}>
            <legend>Include in the ZIP</legend>
            {choices.map(({ format, conflicts, unsupported, eligible }) => (
              <label key={format}>
                <input
                  type="checkbox"
                  aria-label={exportLabels[format]}
                  checked={selected.includes(format)}
                  disabled={!eligible}
                  onChange={(e) => {
                    setExcluded(
                      e.target.checked
                        ? excluded.filter((f) => f !== format)
                        : [...excluded, format],
                    )
                    setStatus('')
                  }}
                />
                <span>
                  {exportLabels[format]}
                  <small>
                    {eligible
                      ? destinations[format]
                      : conflicts
                        ? 'Conflicts with ' +
                          conflicts +
                          ' site ' +
                          (conflicts === 1 ? 'check.' : 'checks.')
                        : 'Cannot verify ' +
                          unsupported +
                          ' site ' +
                          (unsupported === 1 ? 'check.' : 'checks.')}
                  </small>
                </span>
              </label>
            ))}
            <button
              type="button"
              className="secondary-button"
              onClick={download}
              disabled={!selected.length}
            >
              <Download size={15} />
              {busy ? 'Preparing…' : account ? 'Verify and download ZIP' : 'Download ZIP'} (
              {selected.length})
            </button>
          </fieldset>
          {status && <p role="status">{status}</p>}
          <RuleFiles settings={settings} formats={selected} account={account} />
        </>
      )}
    </details>
  )
}
