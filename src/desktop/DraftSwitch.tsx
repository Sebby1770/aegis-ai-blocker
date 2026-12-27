import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowRightLeft,
  BookMarked,
  BookOpen,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  Crosshair,
  GraduationCap,
  History as HistoryIcon,
  LockKeyhole,
  Palette,
  Shield,
  SlidersHorizontal,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react'
import { type RulesSettings } from '../lib/rules-storage'
import {
  changeSummary,
  draftChoices,
  type Choice,
  type History,
  type Panel,
} from './draft-switch'
import { compareDesktopRules, desktopDomains, desktopPolicyName } from './desktop-rules'
import { readCopies, sameDraft } from './desktop-library'
import { desktopPolicies } from './setup'

const icons: Record<string, typeof Shield> = {
  standard: Shield,
  'strict-no-ai': LockKeyhole,
  focus: Crosshair,
  'child-safe': UsersRound,
  'school-exam': GraduationCap,
  workplace: BriefcaseBusiness,
  'creative-allowed': Palette,
  'research-no-chat': BookOpen,
}

const panels: Panel[] = ['Presets', 'Saved', 'History']

type Props = {
  history: History
  busy: boolean
  change: (choice: Choice) => void
  forget: () => void
  library: () => void
  customize: () => void
}

function loadCopies() {
  try {
    return readCopies(localStorage)
  } catch {
    return null
  }
}

function stepLabel(offset: number) {
  const n = Math.abs(offset)
  return (offset < 0 ? 'Undo ' : 'Redo ') + n + (n === 1 ? ' edit' : ' edits')
}

export function DraftSwitch({ history, busy, change, forget, library, customize }: Props) {
  const [panel, setPanel] = useState<Panel>('Presets')
  const [copies] = useState(loadCopies)
  const [choice, setChoice] = useState<Choice>()
  const [confirm, setConfirm] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const historyCount = history.past.length + history.future.length

  const choices = useMemo(() => {
    const current = desktopDomains(history.present)
    return draftChoices(panel, history, copies ?? []).map((candidate) => {
      if (!candidate) return null
      const domains = desktopDomains(candidate.settings)
      return {
        candidate,
        entries: domains.length,
        selected: !candidate.offset && sameDraft(history.present, candidate.settings),
        diff: compareDesktopRules(current, domains),
      }
    })
  }, [history, panel, copies])

  useEffect(() => {
    const el = dialog.current
    if (el && confirm) el.showModal()
    return () => el?.close()
  }, [confirm])

  return (
    <section className="panel draft-switch">
      <header>
        <h2>Switch draft</h2>
        <button className="review-button" disabled={busy} onClick={customize}>
          <SlidersHorizontal size={15} /> Customize
        </button>
      </header>
      <div className="switch-mode" role="group" aria-label="Draft sources">
        {panels.map((name) => (
          <button
            key={name}
            aria-label={name}
            aria-pressed={panel === name}
            onClick={() => setPanel(name)}
          >
            {name}
            {name === 'Saved' && copies && <span>{copies.length}</span>}
            {name === 'History' && <span>{historyCount}</span>}
          </button>
        ))}
      </div>
      <div className="switch-context">
        {panel === 'Presets'
          ? 'Preview changes to your draft. Checks and exceptions carry over.'
          : panel === 'Saved'
            ? 'Saved on this device. Current checks carry over.'
            : 'Up to 20 edits in this window. Closing it clears history.'}
      </div>
      <div
        className="switch-rows"
        role="group"
        key={panel}
        aria-label={panel + ' to compare'}
      >
        {choices.map((item, index) => {
          if (!item)
            return (
              <p className="switch-unreadable" key={copies![index]!.id}>
                {copies![index]!.name} · Could not read this copy.
              </p>
            )
          const { candidate, selected, entries, diff } = item
          const { label, id, offset } = candidate
          const Icon =
            panel === 'Saved' ? BookMarked : offset ? HistoryIcon : (icons[id] ?? Shield)
          const name = offset
            ? stepLabel(offset) + ' · ' + label
            : panel === 'Saved'
              ? 'Review ' + label
              : label
          const delta = selected
            ? 'Current draft'
            : diff.added.length + ' to add, ' + diff.removed.length + ' to remove'
          return (
            <button
              key={id}
              aria-label={name}
              aria-description={entries + ' exact entries. ' + delta}
              title={name + ' · ' + entries + ' entries · ' + delta}
              aria-pressed={selected}
              disabled={busy}
              onClick={() => setChoice(candidate)}
            >
              <Icon size={16} />
              <span className="switch-name">
                {offset && <small>{stepLabel(offset)}</small>}
                {label}
              </span>
              {selected ? (
                <span className="switch-active">
                  <Check size={14} /> Draft
                </span>
              ) : (
                <>
                  <span className="switch-delta" aria-hidden="true">
                    {diff.added.length > 0 && <span>+{diff.added.length}</span>}
                    {diff.removed.length > 0 && (
                      <span className="minus">−{diff.removed.length}</span>
                    )}
                    {!diff.added.length && !diff.removed.length && 'Same rules'}
                  </span>
                  <ChevronRight size={14} />
                </>
              )}
            </button>
          )
        })}
        {!choices.length && (
          <div className="switch-empty">
            {panel === 'Saved' ? (
              <>
                <BookMarked size={26} />
                <strong>
                  {copies ? 'Your saved drafts go here' : 'Library unavailable'}
                </strong>
                <p>
                  {copies
                    ? 'Keep distinct setups for work, home or school.'
                    : 'Your saved data is untouched.'}
                </p>
                <button className="review-button" onClick={library}>
                  Open library <ArrowRight size={15} />
                </button>
              </>
            ) : (
              <>
                <HistoryIcon size={26} />
                <strong>No edits in this window</strong>
                <p>Edit your draft to compare versions here.</p>
              </>
            )}
          </div>
        )}
      </div>
      {historyCount > 0 && panel === 'History' && (
        <button className="clear-history" disabled={busy} onClick={() => setConfirm(true)}>
          <Trash2 size={14} /> Clear edit history
        </button>
      )}
      {choice && (
        <CompareDraft
          current={history.present}
          choice={choice}
          disabled={busy}
          close={() => setChoice(undefined)}
          accept={() => {
            setChoice(undefined)
            change(choice)
          }}
        />
      )}
      {confirm && (
        <dialog
          ref={dialog}
          className="rule-review"
          aria-labelledby="forget-title"
          onCancel={() => setConfirm(false)}
        >
          <h2 id="forget-title">Clear edit history?</h2>
          <p>
            Undo and redo will be cleared. Your current draft, saved copies, recovery
            snapshot and installed rules will stay unchanged.
          </p>
          <footer>
            <button onClick={() => setConfirm(false)}>Cancel</button>
            <button
              className="primary remove-copy"
              disabled={busy}
              onClick={() => {
                setConfirm(false)
                forget()
              }}
            >
              Clear history
            </button>
          </footer>
        </dialog>
      )}
    </section>
  )
}

function Changes({
  label,
  added,
  removed,
}: {
  label: string
  added: string[]
  removed: string[]
}) {
  return (
    <details>
      <summary>
        {label} · {added.length} added · {removed.length} removed
      </summary>
      <ul>
        {added.map((name) => (
          <li key={name}>
            <span>+ Add</span> {name}
          </li>
        ))}
        {removed.map((name) => (
          <li key={name}>
            <span className="minus">− Remove</span> {name}
          </li>
        ))}
      </ul>
    </details>
  )
}

export function CompareDraft({
  current,
  choice,
  space,
  disabled,
  close,
  accept,
}: {
  current: RulesSettings
  choice: Choice
  space?: { installed: ReturnType<typeof compareDesktopRules> | null; stale: boolean }
  disabled: boolean
  close: () => void
  accept: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { offset, label, settings, warnings } = choice
  const summary = useMemo(() => changeSummary(current, settings), [current, settings])
  const { names, risks, groups, checks, conflicts, unchanged, entries, overLimit } = summary
  const preset = desktopPolicies.find((policy) => policy.id === choice.id)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="rule-review transfer-dialog compare-drafts"
      aria-labelledby="compare-draft-title"
      onCancel={close}
    >
      <header>
        <h2 id="compare-draft-title">
          {offset ? stepLabel(offset) : 'Review “' + label + '”'}
        </h2>
        <button className="icon-button" aria-label="Close draft review" onClick={close}>
          <X size={19} />
        </button>
      </header>
      <div className="transfer-content" tabIndex={0}>
        <div className="draft-pair">
          <div>
            <small>Current draft</small>
            <strong>{desktopPolicyName(current)}</strong>
          </div>
          <ArrowRightLeft size={19} />
          <div>
            <small>Proposed draft</small>
            <strong>{desktopPolicyName(settings)}</strong>
          </div>
        </div>
        {preset && <p>{preset.tagline}</p>}
        <p>
          {offset
            ? 'This restores the entire draft from this point, including its checks and exceptions. You can reverse the move with draft history.'
            : space
              ? 'Copy just this policy, including its exceptions, to your draft. Your saved checks stay alongside the imported checks. Desktop rules do not switch automatically.'
              : warnings
              ? 'Your checks carry over. This saved copy replaces the draft’s exceptions.'
              : choice.id === 'fix'
                ? 'Your site checks and existing exceptions carry over. New allow exceptions also remove matching subdomain blocks. New blocks include explicit www aliases where possible.'
                : 'Your checks and exceptions carry over.'}{' '}
          Installed rules stay unchanged.
        </p>
        {space?.stale && (
          <p className="warning" role="alert">The draft or installation changed. Cancel and review again.</p>
        )}
        {warnings?.map((warning) => (
          <p className="warning" key={warning}>
            {warning}
          </p>
        ))}
        {overLimit && (
          <p className="warning">Reduce the draft to 2,000 entries before installation.</p>
        )}
        {!!risks.length && (
          <p className="warning">
            New blocks may disrupt other tools that use {risks.join(', ')}.
          </p>
        )}
        <div className="switch-outcome">
          <strong>{entries} desktop entries</strong>
          <span>
            {checks.length
              ? 'Checks passed · ' +
                (checks.length - conflicts.length) +
                '/' +
                checks.length
              : 'No site checks'}
          </span>
        </div>
        {!!conflicts.length && (
          <>
            <p className="warning">
              Resolve conflicts in Policy checks before applying this draft.
            </p>
            <details open>
              <summary>Conflicts ({conflicts.length})</summary>
              <ul>
                {conflicts.map(({ host, kind, reason }) => (
                  <li key={kind + host}>
                    <strong>{host}</strong> ·{' '}
                    {kind === 'mustWork' ? 'Must work' : 'Must stay blocked'} · {reason}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
        {current.strictMode !== settings.strictMode && (
          <p>Strict mode turns {settings.strictMode ? 'on' : 'off'}.</p>
        )}
        {current.exportFormat !== settings.exportFormat && (
          <p>Export format changes to {settings.exportFormat}.</p>
        )}
        {groups.map((group) => (
          <Changes key={group.label} {...group} />
        ))}
        {space && !space.stale && (
          space.installed
            ? <Changes label="Compared with installed entries" {...space.installed} />
            : <p>Installed entries are unavailable for comparison.</p>
        )}
        {names.added.length || names.removed.length ? (
          <Changes label="Exact entries" added={names.added} removed={names.removed} />
        ) : (
          <p>
            {unchanged
              ? 'This already matches your draft.'
              : 'The exact desktop entries stay the same.'}
          </p>
        )}
      </div>
      <footer>
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          disabled={disabled || space?.stale || (!offset && unchanged)}
          onClick={accept}
        >
          {offset ? 'Restore this draft' : space ? 'Copy to draft' : 'Use as draft'}
        </button>
      </footer>
    </dialog>
  )
}
