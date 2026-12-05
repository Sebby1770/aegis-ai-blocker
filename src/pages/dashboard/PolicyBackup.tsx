import { useRef, useState, type ChangeEvent } from 'react'
import { Download, RotateCcw, Upload } from 'lucide-react'
import { resolveRules } from '../../lib/blocklists'
import { downloadText } from '../../lib/download'
import {
  MAX_BACKUP_BYTES,
  createPolicyBackup,
  parsePolicyBackup,
  type PolicyImport,
} from '../../lib/policy-backup'
import { useRules } from '../../lib/rules-context'

export function PolicyBackup() {
  const rules = useRules()
  const [pending, setPending] = useState<PolicyImport | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const readId = useRef(0)
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const id = ++readId.current
    setPending(null)
    setError('')
    setMessage('')
    setConfirmReset(false)
    try {
      if (file.size > MAX_BACKUP_BYTES)
        throw new Error('Choose a policy backup smaller than 256 KB.')
      const imported = parsePolicyBackup(await file.text())
      if (id === readId.current) {
        setPending(imported)
        setMessage(
          'Backup ready. Review the changes below before restoring; your current policy has not changed.',
        )
      }
    } catch (cause) {
      if (id === readId.current)
        setError(
          cause instanceof Error
            ? cause.message
            : 'The backup could not be read.',
        )
    }
  }
  const backup = () => {
    downloadText('aegis-policy-backup.json', createPolicyBackup(rules))
    setMessage(
      'Policy settings downloaded. This backup contains your preferences and exceptions, without account or payment data.',
    )
    setError('')
  }
  const restore = () => {
    if (!pending) return
    rules.replaceSettings(pending.settings)
    setPending(null)
    setMessage(
      'Policy restored. Review your settings, then export and install the rules to apply them on your devices.',
    )
  }
  const reset = () => {
    ++readId.current
    rules.resetSettings()
    setPending(null)
    setConfirmReset(false)
    setMessage(
      'Default policy restored and exceptions cleared. Installed rules on your devices have not changed.',
    )
  }
  const preview = pending ? resolveRules(pending.settings) : null
  return (
    <section
      className="panel policy-backup"
      aria-label="Policy backup and restore"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Your policy, portable</p>
          <h2>Back up & restore</h2>
        </div>
        <Upload size={20} aria-hidden="true" />
      </div>
      <p className="format-hint">
        Save your categories, strict mode, export format, and exceptions as a
        small JSON file. Restore it in another browser or keep a copy before
        changing your policy.
      </p>
      <div className="button-row">
        <button className="secondary-button" type="button" onClick={backup}>
          <Download size={16} />
          Download settings
        </button>
        <label className="secondary-button policy-file-button">
          <Upload size={16} />
          Choose backup
          <input
            type="file"
            accept=".json,application/json"
            aria-label="Choose policy backup file"
            onChange={(event) => void importFile(event)}
          />
        </label>
        <button
          className="policy-reset-button"
          type="button"
          onClick={() => {
            setConfirmReset(true)
            setPending(null)
            ++readId.current
            setMessage('')
            setError('')
          }}
        >
          <RotateCcw size={15} />
          Reset to defaults
        </button>
      </div>
      {error && (
        <p className="exception-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="policy-feedback" role="status">
          {message}
        </p>
      )}
      {pending && preview && (
        <div className="policy-import-preview">
          <h3>Review before restoring</h3>
          <p>
            Saved {new Date(pending.createdAt).toLocaleDateString()} · Rule pack{' '}
            {pending.rulePackVersion}
          </p>
          <dl>
            <div>
              <dt>Blocking domains</dt>
              <dd>
                {rules.activeDomains.length} → {preview.blocked.length}
              </dd>
            </div>
            <div>
              <dt>Allow exceptions</dt>
              <dd>
                {rules.allowDomains.length} →{' '}
                {pending.settings.allowDomains.length}
              </dd>
            </div>
            <div>
              <dt>Custom blocks</dt>
              <dd>
                {rules.blockDomains.length} →{' '}
                {pending.settings.blockDomains.length}
              </dd>
            </div>
            <div>
              <dt>Strict mode</dt>
              <dd>
                {rules.strictMode ? 'On' : 'Off'} →{' '}
                {pending.settings.strictMode ? 'On' : 'Off'}
              </dd>
            </div>
          </dl>
          {pending.warnings.length > 0 && (
            <ul>
              {pending.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          <p>
            This replaces your current dashboard settings and exceptions. Your
            installed blockers are updated separately.
          </p>
          <div className="button-row">
            <button className="primary-button" type="button" onClick={restore}>
              Restore this policy
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                setPending(null)
                setMessage(
                  'Restore cancelled. Your current policy has not changed.',
                )
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {confirmReset && (
        <div className="policy-import-preview">
          <h3>Restore the default policy?</h3>
          <p>
            This resets categories and export preferences, and removes all your
            allow and block exceptions. Download a backup first if you want to
            keep them.
          </p>
          <div className="button-row">
            <button className="secondary-button" type="button" onClick={reset}>
              Reset settings
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => setConfirmReset(false)}
            >
              Keep my policy
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
