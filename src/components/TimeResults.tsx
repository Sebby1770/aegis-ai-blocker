import { useState } from 'react'
import { CalendarPlus, Check, CircleAlert, Clock3, Globe2, MoveRight, X } from 'lucide-react'
import { calendarEvent, type TimeSlot } from '../../extension/time-finder.js'
import { downloadBlob } from '../lib/download'
import {
  bestPartial, choicesForDay, crossesDate, dayName, formatTime, latestStart,
  periodRows, timeOffset, timeZone, type SearchResult,
} from '../lib/time-search'
import { duration } from '../lib/week'

function Shift({ start, end }: { start: number; end: number }) {
  const offset = timeOffset(start)
  const final = timeOffset(end)
  if (offset === final) return null
  return <span>Clocks change during this period. {offset} to {final}.</span>
}

function describeDay(time: number, result: SearchResult) {
  return time < result.days[0].end ? 'Today' : time < result.days[1].end ? 'Tomorrow' : dayName(time)
}

function Agenda({ result, selected, onSelect }: {
  result: SearchResult
  selected?: number
  onSelect: (time: number) => void
}) {
  const clockChange = result.days.some(day => day.end - day.start !== 86400000)
  return <section className="tf-paper tf-agenda">
    <div className="tf-row"><h2>Next seven days</h2><span><Globe2 size={14} />{timeZone()}</span></div>
    <p>Choose a day to see its first opening.</p>
    <div className="tf-track-row tf-scale" aria-hidden="true">
      <span />
      <div>{['00', '06', '12', '18', '24'].map(h => <span key={h}>{h}</span>)}</div>
      <span>First start</span>
    </div>
    <div className="tf-chart" role="group" aria-label="Choose a day">
      {result.days.map((day, i) => {
        const slot = choicesForDay(result, i)[0]
        const current = selected !== undefined && selected >= day.start && selected < day.end
        const width = day.end - day.start
        const label = dayName(day.start) + (slot ? ', first start ' + formatTime(slot.start) : ', no opening')
        const length = (ms: number) => (100 * ms / width) + '%'
        return <button type="button" className="tf-track-row" aria-label={label}
          title={label} key={day.start} aria-pressed={current} disabled={!slot}
          onClick={() => onSelect(slot.start)}>
          <span>{i === 0 ? 'Today' : dayName(day.start, true)}<small>{i > 0 && new Date(day.start).getDate()}</small></span>
          <span className="tf-track">
            {day.segments.map(seg => <span key={seg.start}
              className={!seg.eligible ? 'tf-out' : seg.ok ? 'tf-in' : 'tf-busy'}
              style={{ left: length(seg.start - day.start), width: length(seg.end - seg.start) }} />)}
            {selected !== undefined && selected < day.end && selected + result.query.minutes * 60000 > day.start &&
              <span className="tf-mark" style={{
                left: length(Math.max(day.start, selected) - day.start),
                width: length(Math.min(day.end, selected + result.query.minutes * 60000) - Math.max(day.start, selected)),
              }} />}
          </span>
          <span>{slot ? formatTime(slot.start) : '—'}</span>
        </button>
      })}
    </div>
    <div className="tf-key">
      <span><i className="tf-in" />Fits</span>
      <span><i className="tf-busy" />Conflict</span>
      <span><i className="tf-out" />Outside hours</span>
      {selected !== undefined && <span><i className="tf-picked" />Selected</span>}
    </div>
    {clockChange && <p>Clocks change this week. Each bar covers one full local date. Tick marks are approximate.</p>}
  </section>
}

function Reasons({ result, selected }: { result: SearchResult; selected?: number }) {
  const partial = selected === undefined ? bestPartial(result) : undefined
  const rows = selected === undefined ? partial ? [{ ...result.rows[partial.row], ...partial }] : []
    : periodRows(result, selected, selected + result.query.minutes * 60000)
  if (!rows.length) return null
  return <section className="tf-paper tf-reasons">
    <h2>{partial ? 'Closest policy' : 'Why this works'}</h2>
    {rows.map((row, i) => <div key={row.start}>
      {(i > 0 || partial) && <hr />}
      <div className="tf-row"><h3>{row.title}</h3>
        <span>{dayName(row.start, true)} {formatTime(row.start)} – {formatTime(row.end)}</span>
      </div>
      {row.checks.map(check => <div className="tf-check" key={check.host} data-ok={check.ok}>
        {check.ok ? <Check size={15} /> : <X size={15} />}
        <p><b>{check.host}</b> · {check.blocked ? 'Blocked' : 'Allowed'}{!check.ok && ' · Goal missed'}
          <span>{check.reason}</span></p>
      </div>)}
    </div>)}
  </section>
}

function EmptyResult({ result, shorten }: { result: SearchResult; shorten: (n: number) => void }) {
  const first = result.impossible[0]
  return <section className="tf-paper tf-empty">
    <CircleAlert size={24} />
    <h2>No uninterrupted {duration(result.query.minutes)} period</h2>
    <p>{result.longest
      ? 'The longest match is ' + duration(result.longest) + '. Try a shorter session or widen your hours.'
      : first
        ? first.host + ' is never ' + (first.blocked ? 'blocked' : 'allowed') + ' during these hours. Check its rule or try another Space.'
        : 'The sites meet their goals at different times. Try a different Space or change your search.'}</p>
    {result.longest > 0 && <button className="tf-action" onClick={() => shorten(result.longest)}>
      Try {duration(result.longest)} <MoveRight size={16} /></button>}
  </section>
}

function AdjustStart({ result, slot, start, onSelect }: {
  result: SearchResult
  slot: TimeSlot
  start: number
  onSelect: (time: number) => void
}) {
  const dayIndex = result.days.findIndex(day => start >= day.start && start < day.end)
  const choices = choicesForDay(result, dayIndex)
  const max = latestStart(result, slot)
  const header = <div className="tf-row"><h3>Start time</h3>
    <b>{formatTime(start)} <small>{timeOffset(start)}</small></b></div>
  return <div className="tf-adjust">
    {choices.length > 1 && <div className="tf-options" role="group" aria-label="Available periods">
      {choices.map((s, i) => <button key={s.start} aria-pressed={s === slot} onClick={() => onSelect(s.start)}>
        <span className="tf-sr">Period {i + 1} at </span>{formatTime(s.start)}
        {timeOffset(s.start) !== timeOffset(choices[0].start) && ' ' + timeOffset(s.start)}
      </button>)}
    </div>}
    {slot.start < max ? <>
      {header}
      <input type="range" min={0} step={1} max={(max - slot.start) / 60000}
        aria-label="Adjust start time" aria-valuetext={formatTime(start) + ' ' + timeOffset(start)}
        value={(start - slot.start) / 60000}
        onChange={e => onSelect(slot.start + Number(e.target.value) * 60000)} />
      <div className="tf-row"><span>{formatTime(slot.start)}</span><span>{formatTime(max)}</span></div>
    </> : <p>Only one start time fits this period.</p>}
  </div>
}

export function TimeResults({ result, shorten, refresh }: {
  result: SearchResult
  shorten: (minutes: number) => void
  refresh: () => void
}) {
  const [chosen, select] = useState<number>()
  const [notice, setNotice] = useState('')
  const match = chosen === undefined ? undefined :
    result.slots.find(slot => chosen >= slot.start && chosen <= latestStart(result, slot))
  const slot = match ?? result.slots[0]
  const start = match ? chosen! : slot?.start
  const end = slot ? start + result.query.minutes * 60000 : 0
  const onSelect = (time: number) => {
    select(time)
    setNotice('')
  }
  const saveEvent = () => {
    if (Date.now() > start || timeOffset(start) !== offset || timeZone() !== zone) {
      refresh()
      select(undefined)
      setNotice('The clock changed. Check the new time before downloading.')
      return
    }
    try {
      const body = calendarEvent(start, end)
      downloadBlob('Focus-time.ics', new Blob([body], { type: 'text/calendar;charset=utf-8' }))
      setNotice('Open Focus-time.ics in your calendar. The file includes no site names.')
    } catch {
      setNotice('Could not create the calendar file. Check your browser downloads.')
    }
  }
  const offset = slot ? timeOffset(start) : ''
  const zone = timeZone()
  return <div className="tf-results">
    <div className="tf-sr" role="status">
      {slot ? dayName(start) + ', ' + formatTime(start) + ' to ' + formatTime(end) : 'No matching time.'}
    </div>
    {slot ? <div className="tf-feature">
      <section className="tf-moment" data-night={new Date(start).getHours() < 6 || new Date(start).getHours() >= 19}>
        <div className="tf-sky" aria-hidden="true"><i /><i /><i /></div>
        <div className="tf-when"><Clock3 size={15} />{start === result.slots[0].start ? 'Next match' : 'Your pick'} · {describeDay(start, result)}</div>
        <h2>{formatTime(start)}<span>–</span>{formatTime(end)}</h2>
        <p>{dayName(start)}{crossesDate(start, end) && ' to ' + dayName(end)} · {duration(result.query.minutes)}
          <Shift start={start} end={end} /></p>
        <button className="tf-calendar" onClick={saveEvent}><CalendarPlus size={17} />Save to calendar</button>
      </section>
      <AdjustStart result={result} slot={slot} start={start} onSelect={onSelect} />
      {notice && <p className="tf-notice" role="status">{notice}</p>}
    </div> : <EmptyResult result={result} shorten={shorten} />}
    {result.conflict && <p className="tf-warning">This Space fails a saved site check. Resolve the conflict in Spaces before using this forecast.</p>}
    <Agenda result={result} selected={start} onSelect={onSelect} />
    <Reasons result={result} selected={start} />
  </div>
}
