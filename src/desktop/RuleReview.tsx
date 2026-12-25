import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Search, X } from 'lucide-react'
import type { compareDesktopRules } from './desktop-rules'

type Changes = ReturnType<typeof compareDesktopRules>
const groups = [
  { id: 'added', label: 'To add' },
  { id: 'removed', label: 'To remove' },
  { id: 'kept', label: 'Unchanged' },
] as const

type Props = {
  changes: Changes
  restoring?: boolean
  repairing?: boolean
  removing?: boolean
  applyLabel: string
  onApply?: () => void
  onClose: () => void
}

export function RuleReview({
  changes,
  restoring,
  repairing,
  removing,
  applyLabel,
  onApply,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [filter, setFilter] = useState<keyof Changes>(
    changes.added.length
      ? 'added'
      : changes.removed.length
        ? 'removed'
        : 'kept',
  )
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const matches = changes[filter].filter((entry) => entry.includes(search))

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="rule-review"
      aria-labelledby="review-title"
      onCancel={onClose}
    >
      <header>
        <h2 id="review-title">
          {removing
            ? 'Turn off protection?'
            : repairing
              ? 'Review repair'
              : 'Review hostnames'}
        </h2>
        <button
          className="icon-button"
          aria-label="Close review"
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </header>
      <p>
        {removing
          ? 'Remove all ' +
            changes.removed.length +
            ' installed Aegis entries. Your draft, site checks and other system entries will stay unchanged.'
          : repairing
            ? onApply
              ? 'Restore the last confirmed list, including any removals below. Your draft will stay unchanged.'
              : 'The confirmed list conflicts with current site checks. Review those checks or prepare a revised draft before changing protection.'
            : restoring
              ? 'Restore this earlier list even if it differs from your current checks. Your draft will stay unchanged.'
              : 'Compare the selected policy with installed rules. Each entry covers one exact hostname.'}{' '}
        Administrator approval is required to change the system file.
      </p>
      <div className="review-filters" role="group" aria-label="Rule changes">
        {groups.map(({ id, label }) => (
          <button
            key={id}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label} <span>{changes[id].length}</span>
          </button>
        ))}
      </div>
      <label className="search-box">
        <Search size={16} />
        <input
          type="search"
          placeholder="Find a hostname"
          aria-label="Find a hostname"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div
        className="review-results"
        key={filter + search}
        role="region"
        aria-label="Matching hostnames"
        tabIndex={0}
      >
        {matches.length ? (
          <ul>
            {matches.map((domain) => (
              <li key={domain}>{domain}</li>
            ))}
          </ul>
        ) : (
          <p>
            {search
              ? 'No matching hostnames in this group.'
              : 'No hostnames in this group.'}
          </p>
        )}
      </div>
      <footer>
        <span role="status">
          {matches.length} of {changes[filter].length} shown
        </span>
        {onApply ? (
          <button
            className="primary"
            onClick={() => {
              onClose()
              onApply()
            }}
          >
            {applyLabel}
            <ArrowRight size={16} />
          </button>
        ) : (
          <button className="primary" onClick={onClose}>
            Done
          </button>
        )}
      </footer>
    </dialog>
  )
}
