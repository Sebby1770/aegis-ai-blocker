import { useMemo, useState, useRef } from 'react'
import { ArrowRight, Clock3, Globe2, Search } from 'lucide-react'
import { clockLabel, weekdays } from '../../../extension/schedule.js'
import { canonicalHost } from '../../lib/blocklists'
import { WeekDialog } from './WeekDialogs'
import {
  catalogChanges,
  changeText,
  compareWeek,
  type Change,
  type compileSpace,
} from '../../lib/space-preview'
import { dayOrder, duration } from '../../lib/week'

type Model = ReturnType<typeof compileSpace>
const outcomes: Change[] = ['opens', 'closes', 'allowed', 'blocked']
const sites = ['cursor.com', 'midjourney.com', 'api.openai.com', 'chatgpt.com']

export function SpaceForecast({ before, after }: { before: Model; after: Model }) {
  const [input, setInput] = useState('cursor.com')
  const host = canonicalHost(input)
  const [showChanges, setShowChanges] = useState(false)
  const holder = useRef<HTMLElement>(null)
  const changes = useMemo(() => catalogChanges(before, after), [before, after])
  const [day, setDay] = useState(1)
  const [at, setAt] = useState(1110)
  const result = useMemo(
    () => (host ? compareWeek(before, after, host) : null),
    [before, after, host],
  )
  const point = result?.days[day].find((span) => span.start <= at && at < span.end)
  return (
    <section ref={holder} className="sp-forecast sp-card" aria-label="Weekly comparison">
      <div className="sp-card-title">
        <h2>Compare a website</h2>
        <small>Browser preview</small>
      </div>
      <label className="sp-search">
        <Globe2 size={18} />
        <input
          aria-label="Website to compare"
          maxLength={2048}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={input}
          onBlur={() => {
            if (host) setInput(host)
          }}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Enter a website"
        />
      </label>
      <div className="sp-chips">
        {sites.map((site) => (
          <button key={site} aria-pressed={site === host} onClick={() => setInput(site)}>
            {site}
          </button>
        ))}
      </div>
      {result && point ? (
        <>
          <div className="sp-hours" aria-live="polite">
            <div>
              <small>Allowed per week</small>
              <div>
                <b>{duration(result.before)}</b>
                <ArrowRight size={18} />
                <b>{duration(result.after)}</b>
              </div>
            </div>
            <span>
              {result.before === result.after
                ? result.minutes.opens
                  ? 'Same total, new hours'
                  : 'No change'
                : duration(Math.abs(result.after - result.before)) +
                  (result.after > result.before ? ' more' : ' less')}
            </span>
          </div>
          <div className="sp-chart">
            <div className="sp-axis">
              {['00', '06', '12', '18', '24'].map((h) => (
                <span key={h}>{h}</span>
              ))}
            </div>
            {dayOrder.map((d) => (
              <div key={d} className="sp-day">
                <button
                  aria-label={'Inspect ' + weekdays[d]}
                  aria-pressed={d === day}
                  onClick={() => setDay(d)}
                >
                  {weekdays[d].slice(0, 3)}
                </button>
                <svg
                  aria-hidden="true"
                  className="sp-track"
                  width="100%"
                  height="28"
                  onClick={(e) => {
                    const box = e.currentTarget.getBoundingClientRect()
                    setAt(
                      Math.max(
                        0,
                        Math.min(1439, Math.floor(((e.clientX - box.left) * 1440) / box.width)),
                      ),
                    )
                    setDay(d)
                  }}
                >
                  {result.days[d].map((cell) => (
                    <rect
                      key={cell.start}
                      x={cell.start / 14.4 + '%'}
                      width={(cell.end - cell.start) / 14.4 + '%'}
                      y={3}
                      height={22}
                      className={'sp-' + cell.change}
                    >
                      <title>
                        {weekdays[d]} · {clockLabel(cell.start)}–{clockLabel(cell.end)} ·{' '}
                        {changeText[cell.change]}
                      </title>
                    </rect>
                  ))}
                  {[25, 50, 75].map((x) => (
                    <line
                      key={x}
                      x1={x + '%'}
                      x2={x + '%'}
                      y1={3}
                      y2={25}
                      stroke="#ffffff"
                      strokeOpacity=".55"
                    />
                  ))}
                  {day === d && (
                    <>
                      <line
                        x1={at / 14.4 + '%'}
                        x2={at / 14.4 + '%'}
                        y1={0}
                        y2={28}
                        stroke="white"
                        strokeWidth={5}
                      />
                      <line
                        x1={at / 14.4 + '%'}
                        x2={at / 14.4 + '%'}
                        y1={0}
                        y2={28}
                        stroke="#152f28"
                        strokeWidth={2}
                      />
                    </>
                  )}
                </svg>
              </div>
            ))}
          </div>
          <div className="sp-legend">
            {outcomes.map((key) => (
              <span key={key}>
                <i className={'sp-' + key} />
                {changeText[key]} · {duration(result.minutes[key])}
              </span>
            ))}
          </div>
          <div className="sp-controls">
            <select
              aria-label="Comparison day"
              value={day}
              onChange={(e) => setDay(+e.target.value)}
            >
              {dayOrder.map((d) => (
                <option key={d} value={d}>
                  {weekdays[d]}
                </option>
              ))}
            </select>
            <input
              aria-label="Comparison time slider"
              type="range"
              min="0"
              max="1439"
              step="1"
              value={at}
              aria-valuetext={clockLabel(at)}
              onChange={(e) => setAt(+e.target.value)}
            />
            <input
              aria-label="Comparison time"
              type="time"
              value={clockLabel(at)}
              onChange={(e) => {
                if (e.target.value) setAt(Math.floor(e.target.valueAsNumber / 60000))
              }}
            />
          </div>
          <div className="sp-outcomes" aria-live="polite">
            {[point.from, point.to].map((trace, i) => (
              <div key={i}>
                <small>{i ? after.space.name : 'Current draft'}</small>
                <strong data-blocked={trace.blocked}>
                  {trace.blocked ? 'Would block' : 'Would allow'}
                </strong>
                <b>
                  {trace.title} · {trace.normal ? 'Normal hours' : 'Scheduled'}
                </b>
                <p>{trace.reason}</p>
              </div>
            ))}
          </div>
          <details className="sp-details">
            <summary>All changes on {weekdays[day]}</summary>
            {result.days[day].map((cell) => (
              <button key={cell.start} onClick={() => setAt(cell.start)}>
                <Clock3 size={14} />
                {clockLabel(cell.start)}–{clockLabel(cell.end)} · {changeText[cell.change]}
              </button>
            ))}
          </details>
        </>
      ) : (
        <p role="status">Enter a valid website to see its week.</p>
      )}
      {changes.length > 0 && (
        <button className="sp-open" onClick={() => setShowChanges(true)}>
          Review {changes.length} affected catalog domains <ArrowRight size={16} />
        </button>
      )}
      {showChanges && (
        <ChangeDialog
          changes={changes}
          close={() => setShowChanges(false)}
          inspect={(site, d, time) => {
            setInput(site)
            setDay(d)
            setAt(time)
            setShowChanges(false)
            requestAnimationFrame(() => {
              holder.current?.querySelector('input')?.focus({ preventScroll: true })
              holder.current?.scrollIntoView({ block: 'start' })
            })
          }}
        />
      )}
      <p className="sp-fine">
        Local time in a standard seven-day week. This checks rules without visiting the site. Sleep,
        clock changes, passes and focus sessions can affect actual hours.
      </p>
    </section>
  )
}

function ChangeDialog({
  changes,
  close,
  inspect,
}: {
  changes: ReturnType<typeof catalogChanges>
  close: () => void
  inspect: (site: string, day: number, time: number) => void
}) {
  const [needle, filter] = useState('')
  const [mode, select] = useState<'all' | 'opens' | 'closes'>('all')
  const rows = changes.filter(
    (row) =>
      (mode === 'all' || row[mode] > 0) &&
      (row.host + ' ' + row.service + ' ' + row.category)
        .toLowerCase()
        .includes(needle.trim().toLowerCase()),
  )
  return (
    <WeekDialog title="Affected catalog domains" close={close}>
      <p>
        Compare the full week with your draft. Choose a site to inspect its first change on the
        timeline. A site can gain and lose hours on different days.
      </p>
      <label className="sp-search">
        <Search size={16} />
        <input
          value={needle}
          onChange={(e) => filter(e.target.value)}
          aria-label="Filter changed sites"
          placeholder="Search names or categories"
        />
      </label>
      <div className="sp-chips">
        {(['all', 'opens', 'closes'] as const).map((m) => (
          <button key={m} aria-pressed={m === mode} onClick={() => select(m)}>
            {m === 'all' ? 'All changes' : changeText[m]}
          </button>
        ))}
      </div>
      <small role="status">
        {rows.length} of {changes.length} changed domains
      </small>
      <div className="sp-changes">
        {rows.map((row) => (
          <button key={row.id} onClick={() => inspect(row.host, row.day, row.at)}>
            <span>
              <b>{row.host}</b>
              <small>{row.service}</small>
            </span>
            <span>
              {row.opens > 0 && <b>+{duration(row.opens)} allowed</b>}
              {row.closes > 0 && <b>+{duration(row.closes)} blocked</b>}
            </span>
            <ArrowRight size={15} />
          </button>
        ))}
      </div>
    </WeekDialog>
  )
}
