import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Download,
  FileUp,
  Pencil,
  Plus,
  Redo2,
  Search,
  Undo2,
} from 'lucide-react'
import {
  clockLabel,
  MAX_WINDOWS,
  suggestWindow,
  weekdays,
  type WeekWindow,
} from '../../../extension/schedule.js'
import { readWeekFile, MAX_WEEK_BYTES } from '../../../extension/week-file.js'
import { canonicalHost, rulePack } from '../../lib/blocklists'
import { useRules } from '../../lib/rules-context'
import { checkWeek } from '../../lib/week-checks'
import {
  changes,
  dayLabel,
  dayOrder,
  dayTrace,
  duration,
  policyTitle,
  timeLabel,
  weekStats,
  type WeekSnapshot,
} from '../../lib/week'
import { useWeek } from '../../lib/week-context'
import { ReplaceWeek, WeekExport, WindowEditor } from './WeekDialogs'
import './week.css'

const percent = (minutes: number) => minutes / 14.4 + '%'
const shortDay = (n: number) => weekdays[n].slice(0, 3)
const when = (value: number) => {
  const date = new Date(value)
  return shortDay(date.getDay()) + ' ' + clockLabel(date.getHours() * 60 + date.getMinutes())
}
function useClock() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const timer = setInterval(tick, 30000)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [])
  return now
}
type Dialog =
  | { kind: 'edit'; initial: WeekWindow; index: number }
  | { kind: 'replace'; source: WeekSnapshot | null }
  | { kind: 'export' }

export function WeekPlanner({ account }: { account?: ReactNode }) {
  const [history, dispatch] = useWeek()
  const { plan, label } = history.present
  const rules = useRules()
  const now = useClock()
  const [dialog, setDialog] = useState<Dialog>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const [probe, setProbe] = useState('cursor.com')
  const [day, setDay] = useState(1)
  const [at, setAt] = useState(600)
  const [manual, setManual] = useState(false)
  const stats = useMemo(() => weekStats(plan), [plan])
  const events = useMemo(() => changes(plan, now), [plan, now])
  const rows = useMemo(() => checkWeek(plan, rules), [plan, rules])
  const host = canonicalHost(probe)
  const current = dayTrace(plan, day, at)
  const selected = rows[current.index + 1]
  const trace = host ? selected.model.trace(host, 'browser') : null
  const failed = rows.filter((row) => row.conflicts.length)
  const next = suggestWindow(plan.windows, rulePack)
  const first = events[0]
  const close = () => setDialog(undefined)
  const edit = (index: number, initial: WeekWindow) => setDialog({ kind: 'edit', index, initial })
  async function open(file: File) {
    setError('')
    setBusy(true)
    try {
      if (file.size > MAX_WEEK_BYTES) throw Error('Choose an Aegis week file up to 8 KB.')
      const plan = readWeekFile(
        new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
        rulePack,
      )
      setDialog({ kind: 'replace', source: { plan, label: 'Imported week' } })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open that file.')
    } finally {
      setBusy(false)
    }
  }
  function sample(d: number, minutes: number) {
    setDay(d)
    setAt(minutes)
    setManual(true)
  }
  const checks = (rules.mustWork?.length ?? 0) + (rules.mustBlock?.length ?? 0)
  return (
    <div className="wk">
      <header className="topbar">
        <div>
          <h1>Week planner</h1>
          <p>Preview a browser schedule. Apply it separately in the extension.</p>
        </div>
        <div className="wk-actions">
          {account}
          <input
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="Week file"
            ref={input}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void open(file)
            }}
          />
          <button disabled={busy} className="wk-light" onClick={() => input.current?.click()}>
            <FileUp size={16} />
            {busy ? 'Opening…' : 'Open week'}
          </button>
          <button
            className="wk-primary"
            disabled={!plan.windows.length || busy}
            onClick={() => setDialog({ kind: 'export' })}
          >
            <Download size={16} />
            Export week
          </button>
        </div>
      </header>
      {error && (
        <p className="wk-warning" role="alert">
          {error}
        </p>
      )}
      <div className="wk-main">
        <section className="wk-board" aria-label="Weekly schedule">
          <div className="wk-top">
            <button
              className="wk-picker"
              onClick={() => setDialog({ kind: 'replace', source: null })}
              aria-label="Choose a week template"
            >
              <CalendarDays size={15} />
              {label} <ChevronDown size={14} />
            </button>
            <h2>
              {duration(stats.minutes)}
              <span> / week</span>
            </h2>
            <p>
              {stats.days
                ? stats.days +
                  ' scheduled ' +
                  (stats.days === 1 ? 'day' : 'days') +
                  ' · ' +
                  duration(7 * 1440 - stats.minutes) +
                  ' normal hours'
                : 'Choose a template or add a window'}
            </p>
          </div>
          <div className="wk-grid">
            <div className="wk-axis">
              {['00', '06', '12', '18', '24'].map((x) => (
                <span key={x}>{x}</span>
              ))}
            </div>
            {dayOrder.map((d) => (
              <div className="wk-line" key={d}>
                <button
                  className="wk-day"
                  aria-label={'Preview ' + weekdays[d]}
                  aria-pressed={d === day}
                  onClick={() => sample(d, at)}
                >
                  {shortDay(d)}
                </button>
                <svg
                  className="wk-band"
                  aria-hidden="true"
                  width="100%"
                  height="28"
                  onClick={(e) => {
                    const box = e.currentTarget.getBoundingClientRect()
                    sample(
                      d,
                      Math.max(
                        0,
                        Math.min(1439, Math.floor((1440 * (e.clientX - box.left)) / box.width)),
                      ),
                    )
                  }}
                >
                  <rect className="wk-track" y="3" width="100%" height="22" rx="5" />
                  {[6, 12, 18].map((t) => (
                    <line
                      x1={(t / 24) * 100 + '%'}
                      x2={(t / 24) * 100 + '%'}
                      y1="3"
                      y2="25"
                      key={t}
                      stroke="#fff"
                      opacity=".18"
                    />
                  ))}
                  {stats.bands[d].map(({ index, start, end }) => (
                    <g key={start}>
                      <title>
                        {policyTitle(plan.windows[index].policyId)} · {clockLabel(start)}–
                        {clockLabel(end)}
                      </title>
                      <rect
                        className={'wk-block c' + index}
                        x={percent(start)}
                        y="3"
                        rx="4"
                        height="22"
                        width={percent(end - start)}
                        strokeWidth="1.2"
                        stroke="#183d33"
                      />
                      {end - start >= 75 && (
                        <text textAnchor="middle" x={percent((start + end) / 2)} y="17.5">
                          {index + 1}
                        </text>
                      )}
                    </g>
                  ))}
                  {d === day && (
                    <g className="wk-marker">
                      <line
                        x1={percent(at)}
                        x2={percent(at)}
                        y1="0"
                        y2="8"
                        stroke="white"
                        strokeWidth="2"
                      />
                      <line
                        x1={percent(at)}
                        x2={percent(at)}
                        y1="21"
                        y2="28"
                        stroke="white"
                        strokeWidth="2"
                      />
                      <circle cx={percent(at)} cy="3" r="3" fill="white" />
                    </g>
                  )}
                </svg>
              </div>
            ))}
          </div>
          <div className="wk-readout" aria-live="polite">
            <Clock3 size={16} />
            <span>
              {shortDay(day)} {clockLabel(at)}
            </span>
            <strong>{selected.title}</strong>
            <button
              onClick={() => {
                const d = new Date()
                sample(d.getDay(), d.getHours() * 60 + d.getMinutes())
              }}
            >
              Now
            </button>
          </div>
        </section>
        <section className="wk-panel wk-editor">
          <header>
            <div>
              <h2>Windows</h2>
              <small>
                {plan.windows.length} of {MAX_WINDOWS} used
              </small>
            </div>
            <div className="wk-actions">
              <button
                className="wk-icon"
                disabled={!history.past.length}
                aria-label="Undo week edit"
                onClick={() => dispatch('undo')}
              >
                <Undo2 size={17} />
              </button>
              <button
                className="wk-icon"
                disabled={!history.future.length}
                aria-label="Redo week edit"
                onClick={() => dispatch('redo')}
              >
                <Redo2 size={17} />
              </button>
            </div>
          </header>
          <div className="wk-items">
            {!plan.windows.length && <p>Set your first days, times and preset.</p>}
            {plan.windows.map((w, i) => (
              <button
                className="wk-item"
                key={i}
                data-selected={current.index === i}
                onClick={() => edit(i, w)}
                aria-label={'Edit window ' + (i + 1) + ' · ' + policyTitle(w.policyId)}
              >
                <i className={'wk-number c' + i}>{i + 1}</i>
                <span>
                  <b>{policyTitle(w.policyId)}</b>
                  <small>
                    {dayLabel(w.days)} · {timeLabel(w)}
                  </small>
                </span>
                {rows[i + 1].conflicts.length ? (
                  <AlertTriangle size={16} aria-label="Check conflict" />
                ) : (
                  <Pencil size={14} />
                )}
              </button>
            ))}
          </div>
          <button
            className="wk-light wk-add"
            disabled={!next}
            onClick={() => next && edit(plan.windows.length, next)}
          >
            <Plus size={15} />
            Add window
          </button>
          <p>Edits stay in this tab until you reload or close it. Save a file to keep them.</p>
        </section>
      </div>
      <div className="wk-secondary">
        <section className="wk-panel wk-probe">
          <header>
            <h2>Try a site</h2>
            <small>Local preview</small>
          </header>
          <label className="wk-search">
            <Search size={16} />
            <input
              aria-label="Site to preview"
              type="text"
              inputMode="url"
              spellCheck="false"
              autoCapitalize="none"
              autoComplete="off"
              value={probe}
              placeholder="example.com"
              maxLength={2048}
              onChange={(e) => setProbe(e.target.value)}
              onBlur={() => {
                if (host) setProbe(host)
              }}
            />
          </label>
          <div className="wk-controls">
            <select
              aria-label="Preview day"
              value={day}
              onChange={(e) => sample(Number(e.target.value), at)}
            >
              {dayOrder.map((d) => (
                <option key={d} value={d}>
                  {weekdays[d]}
                </option>
              ))}
            </select>
            <input
              type="range"
              aria-label="Preview time"
              aria-valuetext={clockLabel(at)}
              min={0}
              max={1439}
              value={at}
              onChange={(e) => sample(day, Number(e.target.value))}
            />
            <input
              type="time"
              aria-label="Exact time"
              value={clockLabel(at)}
              onChange={(e) => {
                if (e.target.value) sample(day, Math.floor(e.target.valueAsNumber / 60000))
              }}
            />
          </div>
          {trace ? (
            <div className="wk-result" aria-live="polite">
              <strong data-blocked={trace.blocked}>
                {trace.blocked ? 'Would block' : 'Would allow'}
              </strong>
              <span>
                {selected.title}
                {current.until && ' · until ' + current.until}
              </span>
              <p>{trace.reason}</p>
            </div>
          ) : (
            <p>Enter a valid hostname or website address.</p>
          )}
          <details>
            <summary>Compare all windows</summary>
            {host &&
              rows.map((row) => {
                const verdict = row.model.trace(host, 'browser')
                return (
                  <div className="wk-trace" key={row.index}>
                    <b>{row.index < 0 ? 'Normal hours' : row.index + 1 + ' · ' + row.title}</b>
                    <span>{verdict.blocked ? 'Block' : 'Allow'}</span>
                    <small>{verdict.reason}</small>
                  </div>
                )
              })}
          </details>
          {failed.length ? (
            <details className="wk-warning">
              <summary>
                {failed.length} {failed.length === 1 ? 'period has' : 'periods have'} conflicting
                checks
              </summary>
              {failed.map((row) => (
                <section key={row.index}>
                  <b>
                    {row.index >= 0 ? row.index + 1 + ' · ' : ''}
                    {row.title}
                  </b>
                  {row.conflicts.map((c) => (
                    <p key={c.kind + c.host}>
                      {c.host} · {c.kind === 'mustBlock' ? 'must stay blocked' : 'must work'} ·{' '}
                      {c.reason}
                    </p>
                  ))}
                </section>
              ))}
            </details>
          ) : (
            checks > 0 && (
              <p>
                <Check size={14} /> All {checks} draft site checks pass across the week.
              </p>
            )
          )}
          <p>
            {!manual && 'Choose a time on the chart or use the slider. '}Predictions use your draft
            and its exceptions. Sites are never visited.
          </p>
        </section>
        <section className="wk-panel wk-upcoming">
          <header>
            <h2>Next changes</h2>
            <Clock3 size={17} />
          </header>
          <p>
            {Intl.DateTimeFormat().resolvedOptions().timeZone?.replaceAll('_', ' ') ||
              'Device time'}{' '}
            · Local time
          </p>
          {first ? (
            <ol>
              {events.map((event) => {
                const i = event.upcoming ? plan.windows.indexOf(event.upcoming) : -1
                return (
                  <li key={event.next}>
                    <i className={'wk-dot c' + i} />
                    <span>{when(event.next)}</span>
                    <b>{event.upcoming ? policyTitle(event.upcoming.policyId) : 'Normal hours'}</b>
                  </li>
                )
              })}
            </ol>
          ) : (
            <p>No scheduled changes.</p>
          )}
          <p>
            Outside these windows, the extension uses its normal policy. Pauses, sessions and sleep
            can change the result.
          </p>
        </section>
      </div>
      <details className="wk-panel wk-notes">
        <summary>
          <ChevronRight size={16} />
          How do I activate my schedule?
        </summary>
        <p>
          Export your week, then open it under Weekly schedule in the Aegis browser extension.
          Review the presets and save to activate. The planner uses your current draft for normal
          hours. The extension keeps its own settings and checks. For the closest match, import your
          policy separately before enabling a schedule.
        </p>
        <p>
          Windows repeat in local time. A window ending the next day is marked +1. Clock changes can
          shorten or lengthen a window. Weekly totals use a standard seven-day week.
        </p>
      </details>
      {dialog?.kind === 'edit' && (
        <WindowEditor initial={dialog.initial} index={dialog.index} close={close} />
      )}
      {dialog?.kind === 'replace' && <ReplaceWeek source={dialog.source} close={close} />}
      {dialog?.kind === 'export' && <WeekExport hasConflicts={!!failed.length} close={close} />}
    </div>
  )
}
