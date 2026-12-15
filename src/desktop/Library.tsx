import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Bookmark, FileDown, FolderOpen, LockKeyhole, Trash2 } from 'lucide-react'
import { downloadText } from '../lib/download'
import type { RulesSettings } from '../lib/rules-storage'
import { desktopPolicyName } from './desktop-rules'
import { readDesktopBackup } from './import-policy'
import {
  copyLimit,
  nameLimit,
  exportDraft,
  readCopies,
  sameDraft,
  updateCopies,
  type DesktopCopy,
} from './desktop-library'
import { ImportPolicy, ReviewPolicy } from './ImportPolicy'

type Props = {
  settings: RulesSettings
  count: number
  disabled: boolean
  update: (settings: RulesSettings) => void
  notify: (message: string) => void
}

type Prompt =
  | { action: 'delete'; copy: DesktopCopy }
  | { action: 'review'; name: string; backup: ReturnType<typeof readDesktopBackup> }

function loadLibrary() {
  try {
    return readCopies(localStorage)
  } catch {
    return null
  }
}

function summary(copy: DesktopCopy) {
  try {
    const backup = readDesktopBackup(copy.backup)
    const { settings } = backup
    const count = (settings.mustWork?.length ?? 0) + (settings.mustBlock?.length ?? 0)
    return {
      backup,
      date: new Date(backup.createdAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      description: [
        desktopPolicyName(settings),
        settings.allowDomains.length + ' allowed',
        settings.blockDomains.length +
          (settings.blockDomains.length === 1 ? ' extra block' : ' extra blocks'),
        count + (count === 1 ? ' check' : ' checks'),
      ].join(' · '),
    }
  } catch {
    return null
  }
}

export function Library({ settings, count, disabled, update, notify }: Props) {
  const [copies, setCopies] = useState(loadLibrary)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [prompt, setPrompt] = useState<Prompt>()
  const dialog = useRef<HTMLDialogElement>(null)
  const rows = useMemo(() => copies?.map((copy) => ({ copy, detail: summary(copy) })), [copies])

  useEffect(() => {
    const modal = dialog.current
    if (modal && prompt?.action === 'delete') modal.showModal()
    return () => modal?.close()
  }, [prompt])

  function change(action: Parameters<typeof updateCopies>[1]) {
    setError('')
    try {
      setCopies(updateCopies(localStorage, action))
      if (action.action === 'save') setName('')
      notify(action.action === 'save' ? 'Draft saved on this computer.' : 'Saved copy deleted.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The library is unavailable.')
    }
    setPrompt(undefined)
  }

  function download() {
    setError('')
    try {
      downloadText('aegis-policy.json', exportDraft(settings))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not export this policy.')
    }
  }

  return (
    <div className="desktop-library">
      <section className="panel save-draft">
        <header>
          <div>
            <h2>Save the current draft</h2>
            <p>
              {desktopPolicyName(settings)} · {count} desktop hostnames
            </p>
          </div>
          <LockKeyhole size={18} aria-label="Stored on this computer" />
        </header>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            change({ action: 'save', settings, name })
          }}
        >
          <input
            type="text"
            value={name}
            maxLength={nameLimit}
            disabled={!copies || disabled}
            aria-label="Copy name"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setName(event.currentTarget.value)}
            placeholder="Give this setup a name, like Work, Home or Study"
          />
          <button className="primary" disabled={!copies || disabled || !name.trim()}>
            <Bookmark size={16} /> Save copy
          </button>
        </form>
        <p>Copies stay on this computer. Switching drafts never changes installed rules.</p>
        {!copies && (
          <p className="warning" role="alert">
            The library could not be read. Your saved data is untouched.
          </p>
        )}
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
      </section>

      {rows && (
        <section className="panel saved-drafts" aria-label="Saved copies">
          <header>
            <h2>Saved copies</h2>
            <small>
              {rows.length} of {copyLimit}
            </small>
          </header>
          {rows.length === 0 && (
            <div className="empty-library">
              <FolderOpen size={26} />
              <div>
                <strong>No saved copies yet</strong>
                <p>Save a draft above to keep its preset, exceptions and checks together.</p>
              </div>
            </div>
          )}
          <ul>
            {rows.map(({ copy, detail }) => (
              <li key={copy.id}>
                <div>
                  <strong>{copy.name}</strong>
                  {detail &&
                    !detail.backup.warnings.length &&
                    sameDraft(settings, detail.backup.settings) && (
                      <span className="matches-draft">Matches draft</span>
                    )}
                  <p>
                    {detail
                      ? detail.date + ' · ' + detail.description
                      : 'This copy cannot be read with this version.'}
                  </p>
                  {!!detail?.backup.warnings.length && (
                    <small>Review needed for this rule pack</small>
                  )}
                </div>
                {detail && (
                  <button
                    className="review-button"
                    disabled={disabled}
                    aria-label={'Review ' + copy.name}
                    onClick={() =>
                      setPrompt({ action: 'review', name: copy.name, backup: detail.backup })
                    }
                  >
                    Review <ArrowRight size={15} />
                  </button>
                )}
                <button
                  className="icon-button"
                  aria-label={'Delete ' + copy.name}
                  title="Delete saved copy"
                  disabled={disabled}
                  onClick={() => setPrompt({ action: 'delete', copy })}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel transfer-draft">
        <h2>Move your draft to another device</h2>
        <p>
          JSON files include private hostnames, exceptions and checks. Only share them with someone
          you trust.
        </p>
        <div className="transfer-actions">
          <button className="review-button" disabled={disabled} onClick={download}>
            <FileDown size={16} /> Export draft JSON
          </button>
          <ImportPolicy settings={settings} update={update} disabled={disabled} />
        </div>
      </section>

      {prompt?.action === 'review' && (
        <ReviewPolicy
          name={prompt.name}
          backup={prompt.backup}
          settings={settings}
          disabled={disabled}
          update={(next) => {
            update(next)
            notify('Draft changed. Installed rules are unchanged.')
          }}
          onClose={() => setPrompt(undefined)}
        />
      )}
      {prompt?.action === 'delete' && (
        <dialog
          ref={dialog}
          className="rule-review"
          aria-labelledby="delete-title"
          onCancel={() => setPrompt(undefined)}
        >
          <h2 id="delete-title">Delete “{prompt.copy.name}”?</h2>
          <p>
            This permanently removes the saved copy. Your draft and installed rules stay unchanged.
          </p>
          <footer>
            <button onClick={() => setPrompt(undefined)}>Cancel</button>
            <button
              className="primary remove-copy"
              disabled={disabled}
              onClick={() => change({ action: 'delete', id: prompt.copy.id })}
            >
              Delete copy
            </button>
          </footer>
        </dialog>
      )}
    </div>
  )
}
