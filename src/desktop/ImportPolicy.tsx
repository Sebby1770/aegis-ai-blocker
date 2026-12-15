import { useEffect, useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import { MAX_BACKUP_BYTES, type PolicyImport } from '../lib/policy-backup'
import { desktopPolicyName } from './desktop-rules'
import type { RulesSettings } from '../lib/rules-storage'
import { previewDesktopBackup, readDesktopBackup } from './import-policy'

type Props = {
  settings: RulesSettings
  update: (value: RulesSettings) => void
  disabled: boolean
}

export function ImportPolicy({ settings, update, disabled }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const [backup, setBackup] = useState<PolicyImport | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [imported, setImported] = useState<RulesSettings>()
  async function read(file: File) {
    setLoading(true)
    setImported(undefined)
    setError('')
    try {
      if (file.size > MAX_BACKUP_BYTES)
        throw new Error('Choose a policy backup no larger than 256 KB.')
      setBackup(readDesktopBackup(await file.text()))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open this policy file.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="desktop-transfer">
      <button
        className="review-button"
        disabled={disabled || loading}
        onClick={() => picker.current?.click()}
      >
        <FileUp size={16} />
        {loading ? 'Reading policy…' : 'Import policy JSON'}
      </button>
      <input
        ref={picker}
        hidden
        type="file"
        accept=".json,application/json"
        aria-label="Aegis policy backup"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void read(file)
        }}
      />
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      {imported === settings && <p role="status">Draft imported. Installed rules are unchanged.</p>}
      {backup && (
        <ReviewPolicy
          backup={backup}
          disabled={disabled}
          settings={settings}
          update={(next) => {
            update(next)
            setImported(next)
          }}
          onClose={() => setBackup(null)}
        />
      )}
    </div>
  )
}

type ReviewProps = Props & { backup: PolicyImport; name?: string; onClose: () => void }

export function ReviewPolicy({ backup, settings, name, disabled, update, onClose }: ReviewProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const review = previewDesktopBackup(settings, backup)
  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="rule-review transfer-dialog"
      aria-labelledby="transfer-title"
      onCancel={onClose}
    >
      <h2 id="transfer-title">{name ? 'Review “' + name + '”' : 'Review imported policy'}</h2>
      <div className="transfer-content" tabIndex={0}>
        <p>
          <strong>{desktopPolicyName(review.settings)}</strong> · {review.count} desktop hostnames
        </p>
        <p>
          Compared with your draft, {review.changes.added.length} to add and{' '}
          {review.changes.removed.length} to remove. Replacing the draft also replaces its
          exceptions. Your current checks are kept alongside the new ones.
        </p>
        <p>Installed rules stay unchanged until you review and apply the draft separately.</p>
        {backup.warnings.map((warning) => (
          <p key={warning} className="warning">
            {warning}
          </p>
        ))}
        <p>
          <strong>
            {review.checks.length} {review.checks.length === 1 ? 'check' : 'checks'} ·{' '}
            {review.conflicts.length} {review.conflicts.length === 1 ? 'conflict' : 'conflicts'}
          </strong>
        </p>
        {review.conflicts.length > 0 && <p>Resolve conflicts before applying this policy.</p>}
        {review.conflicts.map(({ host, kind, reason }) => (
          <p key={kind + host}>
            {host} · {kind === 'mustWork' ? 'Must keep working' : 'Must be blocked'} · {reason}
          </p>
        ))}
        {(
          [
            ['Add to draft', review.changes.added],
            ['Remove from draft', review.changes.removed],
            [
              'Removed allow exceptions',
              settings.allowDomains.filter((item) => !review.settings.allowDomains.includes(item)),
            ],
            [
              'Removed extra blocks',
              settings.blockDomains.filter((item) => !review.settings.blockDomains.includes(item)),
            ],
            ['Allow exceptions', review.settings.allowDomains],
            ['Extra blocks', review.settings.blockDomains],
            ['Must keep working', review.settings.mustWork],
            ['Must be blocked', review.settings.mustBlock],
          ] as const
        ).map(([title, names]) => (
          <details key={title}>
            <summary>
              {title} ({names.length})
            </summary>
            <ul>
              {names.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </details>
        ))}
      </div>
      <footer>
        <button onClick={onClose}>{name ? 'Cancel' : 'Cancel import'}</button>
        <button
          className="primary"
          disabled={disabled}
          onClick={() => {
            update(review.settings)
            onClose()
          }}
        >
          {name ? 'Use as draft' : 'Replace draft'}
        </button>
      </footer>
    </dialog>
  )
}
