import { useEffect, useRef, useState } from 'react'
import { rulePack } from '../lib/blocklists'
import { compileImpact } from '../lib/impact'
import { matchPolicyId } from '../lib/policies'
import type { RulesSettings } from '../lib/rules-storage'
import { compareDesktopRules, desktopDomains } from './desktop-rules'

type Props = {
  settings: RulesSettings
  update: (next: RulesSettings) => void
  close: () => void
}

export function Customize({ settings, update, close }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const [categories, setCategories] = useState(settings.enabledCategories)
  const [strict, setStrict] = useState(settings.strictMode)
  const next = { ...settings, enabledCategories: categories, strictMode: strict }
  const model = compileImpact(next)
  const conflicts = model.check('desktop').filter((check) => check.verdict !== 'pass')
  const diff = compareDesktopRules(desktopDomains(settings), [...model.desktop])
  const changed =
    strict !== settings.strictMode ||
    rulePack.categories.some(({ id }) => categories[id] !== settings.enabledCategories[id])

  useEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      className="rule-review transfer-dialog customize"
      ref={modal}
      onCancel={close}
      aria-labelledby="custom-title"
    >
      <header>
        <h2 id="custom-title">Customize your draft</h2>
      </header>
      <div className="transfer-content">
        <p>Check the categories to block. Your exceptions and checks stay in place.</p>
        {rulePack.categories.map(({ id, name, description }) => (
          <label key={id}>
            <input
              aria-label={name}
              type="checkbox"
              checked={categories[id]}
              onChange={(event) =>
                setCategories({ ...categories, [id]: event.currentTarget.checked })
              }
            />
            <span>
              <strong>{name}</strong>
              <small>{description}</small>
            </span>
          </label>
        ))}
        <label>
          <input
            aria-label="Strict mode"
            type="checkbox"
            checked={strict}
            onChange={(event) => setStrict(event.currentTarget.checked)}
          />
          <span>
            <strong>Strict mode</strong>
            <small>
              Include shared services in selected categories. This may disrupt unrelated tools.
            </small>
          </span>
        </label>
      </div>
      <div className="category-impact" role="status">
        <strong>{model.desktop.size} desktop hostnames</strong>
        <div>
          {diff.added.length} to add · {diff.removed.length} to remove from your draft
        </div>
        {conflicts.length > 0 && (
          <div className="needs-review">
            Resolve {conflicts.length} {conflicts.length === 1 ? 'conflict' : 'conflicts'} before
            applying.
          </div>
        )}
        {model.desktop.size === 0 && <div>To remove installed rules, use Turn off protection.</div>}
      </div>
      <footer>
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          disabled={!changed}
          onClick={() => {
            update({ ...next, activePolicyId: matchPolicyId(next) })
            close()
          }}
        >
          Update draft
        </button>
      </footer>
    </dialog>
  )
}
