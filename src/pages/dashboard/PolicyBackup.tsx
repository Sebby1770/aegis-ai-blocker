import type { RulesSettings } from '../../lib/rules-storage'
import { useRef, useState, type ChangeEvent } from 'react'
import { Download, RotateCcw, Upload } from 'lucide-react'
import { exportLabels, resolveRules } from '../../lib/blocklists'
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
        setError(cause instanceof Error ? cause.message : 'The backup could not be read.')
    }
  }
  const backup = () => {
    const raw = createPolicyBackup(rules)
    try {
      parsePolicyBackup(raw)
    } catch {
      setError('Reduce the number or length of your rules to create a restorable file.')
      return
    }
    downloadText('aegis-policy-backup.json', raw)
    setMessage(
      'Policy settings downloaded. This backup contains your preferences, exceptions and local checks, without account or payment data.',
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
  return (
    <section className="panel policy-backup" aria-label="Policy backup and restore">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Your policy, portable</p>
          <h2>Back up & restore</h2>
        </div>
        <Upload size={20} aria-hidden="true" />
      </div>
      <p className="format-hint">
        Save your categories, strict mode, export format, exceptions and local checks as a small
        JSON file. Restore it in another browser or keep a copy before changing your policy.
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
      {pending && (
        <RestorePreview
          pending={pending}
          restore={restore}
          cancel={() => {
            setPending(null)
            setMessage('Restore cancelled.')
          }}
        />
      )}
      {confirmReset && (
        <div className="policy-import-preview">
          <h3>Restore the default policy?</h3>
          <p>
            This resets categories and export preferences, and removes your checks and all allow and
            block exceptions. Download a backup first if you want to keep them.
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

export function RestorePreview({
  pending,
  baseline,
  restore,
  cancel,
}: {
  pending: PolicyImport
  baseline?: { name: string; settings: RulesSettings }
  restore: () => void
  cancel: () => void
}) {
  const draft = useRules()
  const prior = baseline?.settings ?? draft
  const before = resolveRules(prior)
  const rules = { ...prior, activeDomains: before.blocked, activeAllowed: before.allowed }
  const preview = resolveRules(pending.settings)
  const differences = [
    [
      'Enabled categories',
      Object.keys(pending.settings.enabledCategories).filter(
        (k) => pending.settings.enabledCategories[k] && !rules.enabledCategories[k],
      ),
    ],
    [
      'Disabled categories',
      Object.keys(pending.settings.enabledCategories).filter(
        (k) => !pending.settings.enabledCategories[k] && rules.enabledCategories[k],
      ),
    ],
    ['Added must-work checks', difference(pending.settings.mustWork ?? [], rules.mustWork ?? [])],
    ['Removed must-work checks', difference(rules.mustWork ?? [], pending.settings.mustWork ?? [])],
    [
      'Added must-block checks',
      difference(pending.settings.mustBlock ?? [], rules.mustBlock ?? []),
    ],
    [
      'Removed must-block checks',
      difference(rules.mustBlock ?? [], pending.settings.mustBlock ?? []),
    ],
    ['Added block rules', difference(preview.blocked, rules.activeDomains)],
    ['Removed block rules', difference(rules.activeDomains, preview.blocked)],
    ['Added allow exceptions', difference(preview.allowed, rules.activeAllowed)],
    ['Removed allow exceptions', difference(rules.activeAllowed, preview.allowed)],
    ['Added custom blocks', difference(pending.settings.blockDomains, rules.blockDomains)],
    ['Removed custom blocks', difference(rules.blockDomains, pending.settings.blockDomains)],
  ] as const

  return (
    <div className="policy-import-preview">
      <h3>{baseline ? 'Changes from ' + baseline.name : 'Review before restoring'}</h3>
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
            {rules.allowDomains.length} → {pending.settings.allowDomains.length}
          </dd>
        </div>
        <div>
          <dt>Custom blocks</dt>
          <dd>
            {rules.blockDomains.length} → {pending.settings.blockDomains.length}
          </dd>
        </div>
        <div>
          <dt>Strict mode</dt>
          <dd>
            {rules.strictMode ? 'On' : 'Off'} → {pending.settings.strictMode ? 'On' : 'Off'}
          </dd>
        </div>
      </dl>
      <p>
        Format · {exportLabels[rules.exportFormat]} → {exportLabels[pending.settings.exportFormat]}
      </p>
      {differences.map(([label, domains]) => {
        return (
          domains.length > 0 && (
            <details key={label} className="domain-difference">
              <summary>
                {label} ({domains.length})
              </summary>
              <ul>
                {domains.map((domain) => (
                  <li key={domain}>{domain}</li>
                ))}
              </ul>
            </details>
          )
        )
      })}
      {pending.warnings.length > 0 && (
        <ul>
          {pending.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      {baseline ? (
        <p>Comparison only. Your current draft and both saved copies are unchanged.</p>
      ) : (
        <>
          <p>
            This replaces your current dashboard settings and exceptions. Your installed blockers
            are updated separately.
          </p>
          <div className="button-row">
            <button className="primary-button" type="button" onClick={restore}>
              Restore this policy
            </button>
            <button className="secondary-button" type="button" onClick={cancel}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function difference(source: string[], other: string[]) {
  const existing = new Set(other)
  return source.filter((domain) => !existing.has(domain))
}
