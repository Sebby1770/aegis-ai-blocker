import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, Download, LockKeyhole, Trash2, X } from 'lucide-react'
import { weekdays, type Week, type WeekWindow } from '../../../extension/schedule.js'
import { writeWeekFile } from '../../../extension/week-file.js'
import { rulePack } from '../../lib/blocklists'
import { downloadText } from '../../lib/download'
import {
  createWeek,
  dayLabel,
  dayOrder,
  examples,
  policyTitle,
  timeLabel,
  type WeekSnapshot,
} from '../../lib/week'
import { useWeek } from '../../lib/week-context'

type Close = { close: () => void }

export function WeekDialog({
  title,
  close,
  children,
}: Close & { title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className="wk-dialog" aria-label={title} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button className="wk-icon" aria-label="Close dialog" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  )
}

export function WeekList({ plan }: { plan: Week }) {
  return (
    <ul className="wk-summary">
      {plan.windows.map((w, i) => (
        <li key={i}>
          <span>
            <i className={'wk-dot c' + i} />
            {policyTitle(w.policyId)}
          </span>
          <small>
            {dayLabel(w.days)} · {timeLabel(w)}
          </small>
        </li>
      ))}
    </ul>
  )
}

export function WindowEditor({
  initial,
  index,
  close,
}: Close & { initial: WeekWindow; index: number }) {
  const [
    {
      present: { plan },
    },
    dispatch,
  ] = useWeek()
  const [draft, setDraft] = useState(initial)
  const [remove, setRemove] = useState(false)
  const saved = index < plan.windows.length
  const candidate = [...plan.windows]
  candidate[index] = draft
  let updated: Week | undefined
  let issue = ''
  try {
    updated = createWeek(candidate)
  } catch (e) {
    issue = (e as Error).message
  }
  function apply(next: Week) {
    dispatch({ plan: next, label: 'My week' })
    close()
  }
  function change(patch: Partial<WeekWindow>) {
    setDraft({ ...draft, ...patch })
    setRemove(false)
  }
  return (
    <WeekDialog title={saved ? 'Edit window' : 'Add window'} close={close}>
      <label className="wk-field">
        Preset
        <select value={draft.policyId} onChange={(e) => change({ policyId: e.target.value })}>
          {rulePack.policies.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <p>{rulePack.policies.find((p) => p.id === draft.policyId)?.tagline}</p>
      <fieldset className="wk-days">
        <legend>Starting days</legend>
        {dayOrder.map((day) => {
          const on = draft.days.includes(day)
          return (
            <button
              aria-label={weekdays[day]}
              key={day}
              aria-pressed={on}
              onClick={() =>
                change({ days: on ? draft.days.filter((d) => d !== day) : [...draft.days, day] })
              }
            >
              {weekdays[day].slice(0, 2)}
            </button>
          )
        })}
      </fieldset>
      <div className="wk-pair">
        <label className="wk-field">
          Start time
          <input
            type="time"
            required
            value={draft.start}
            onChange={(e) => change({ start: e.target.value })}
          />
        </label>
        <label className="wk-field">
          End time
          <input
            type="time"
            required
            value={draft.end}
            onChange={(e) => change({ end: e.target.value })}
          />
        </label>
      </div>
      {issue ? (
        <p className="wk-warning" role="alert">
          {issue}
        </p>
      ) : (
        <p>
          {draft.end < draft.start ? 'Ends the following day. ' : ''}Uses the local time on each
          device.
        </p>
      )}
      {remove && (
        <p className="wk-warning" role="alert">
          Remove this window from the week? You can undo this change.
        </p>
      )}
      <footer>
        {saved && (
          <button
            className="wk-danger"
            onClick={() =>
              remove
                ? apply(createWeek(plan.windows.filter((_, i) => i !== index)))
                : setRemove(true)
            }
          >
            <Trash2 size={15} />
            {remove ? 'Confirm removal' : 'Remove'}
          </button>
        )}
        <button className="wk-light" onClick={close}>
          Cancel
        </button>
        {!remove && (
          <button
            className="wk-primary"
            disabled={!updated}
            onClick={() => updated && apply(updated)}
          >
            <Check size={16} />
            {saved ? 'Save window' : 'Add to week'}
          </button>
        )}
      </footer>
    </WeekDialog>
  )
}

export function ReplaceWeek({ source, close }: Close & { source: WeekSnapshot | null }) {
  const [, dispatch] = useWeek()
  const [preview, setPreview] = useState(
    source ?? { plan: createWeek(examples['Work week']), label: 'Work week' },
  )
  return (
    <WeekDialog title={source ? 'Review week' : 'Choose a starting point'} close={close}>
      {!source && (
        <div className="wk-choices">
          {Object.entries(examples).map(([label, windows]) => (
            <button
              className="wk-light"
              key={label}
              aria-pressed={preview.label === label}
              onClick={() => setPreview({ label, plan: createWeek(windows) })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {preview.plan.windows.length > 0 ? (
        <WeekList plan={preview.plan} />
      ) : (
        <p>Start with a blank timetable.</p>
      )}
      <p>
        This replaces the week in this tab. Your draft rules and installed schedule stay as they
        are.
      </p>
      <footer>
        <button className="wk-light" onClick={close}>
          Cancel
        </button>
        <button
          className="wk-primary"
          onClick={() => {
            dispatch(preview)
            close()
          }}
        >
          Use this week
          <ArrowRight size={16} />
        </button>
      </footer>
    </WeekDialog>
  )
}

export function WeekExport({ hasConflicts, close }: Close & { hasConflicts: boolean }) {
  const [
    {
      present: { plan },
    },
  ] = useWeek()
  const [done, setDone] = useState(false)
  return (
    <WeekDialog title="Take your week to the browser" close={close}>
      <p>
        <LockKeyhole size={14} /> This file contains days, times, presets and the catalog version.
        It leaves out all sites, personal checks and exceptions.
      </p>
      <WeekList plan={plan} />
      {hasConflicts && (
        <p className="wk-warning" role="alert">
          Some draft checks fail. You can keep this file for editing. The extension will refuse
          schedules that fail its own checks.
        </p>
      )}
      <ol>
        <li>Download the week file to your computer.</li>
        <li>
          In Aegis for Chrome, Edge or Brave, choose <b>Weekly schedule → Open week</b>.
        </li>
        <li>
          Review the changes with your extension settings. Choose <b>Turn on schedule</b> or{' '}
          <b>Save schedule</b> to apply.
        </li>
      </ol>
      {done && <p role="status">Download requested. The extension still needs your approval.</p>}
      <footer>
        <button className="wk-light" onClick={close}>
          {done ? 'Done' : 'Cancel'}
        </button>
        <button
          className="wk-primary"
          onClick={() => {
            downloadText('aegis-week.json', writeWeekFile(plan, rulePack))
            setDone(true)
          }}
        >
          <Download size={15} /> Download week file
        </button>
      </footer>
    </WeekDialog>
  )
}
