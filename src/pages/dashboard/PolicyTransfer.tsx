import { useState } from 'react'
import { Download, Share2 } from 'lucide-react'
import { downloadText } from '../../lib/download'
import { createPolicyBackup } from '../../lib/policy-backup'
import type { RulesSettings } from '../../lib/rules-storage'

export function PolicyTransfer({ settings }: { settings: RulesSettings }) {
  const [downloaded, setDownloaded] = useState(false)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const name = 'aegis-policy.json'
  const supported =
    typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
  async function share() {
    if (busy) return
    setBusy(true)
    setStatus('')
    try {
      const files = [new File([createPolicyBackup(settings)], name, { type: 'application/json' })]
      if (!navigator.canShare({ files })) throw new Error()
      await navigator.share({ files, title: 'Aegis policy' })
      setStatus('Sharing finished. Review the policy in the receiving app.')
    } catch (error) {
      setStatus(
        error instanceof Error && error.name === 'AbortError'
          ? 'Sharing cancelled.'
          : 'File sharing is unavailable here. Download the policy instead.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="policy-transfer">
      <button
        type="button"
        className="primary-button"
        onClick={() => {
          downloadText(name, createPolicyBackup(settings))
          setDownloaded(true)
        }}
      >
        <Download size={16} />
        {downloaded ? 'Download again' : 'Download policy'}
      </button>
      {supported && (
        <button type="button" className="secondary-button" disabled={busy} onClick={share}>
          <Share2 size={15} />
          {busy ? 'Opening…' : 'Share file'}
        </button>
      )}
      {status && <small role="status">{status}</small>}
    </div>
  )
}
