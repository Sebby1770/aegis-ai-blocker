import { CalendarDays, Clock3 } from 'lucide-react'
import { clockLabel, weekdays, type Week } from '../../extension/schedule.js'
import { dayOrder, duration, weekStats } from '../lib/week'

type Point = { day: number; minute: number }

export function SpaceWeek({
  plan,
  point,
  select,
}: {
  plan: Week
  point?: Point | null
  select?: (point: Point) => void
}) {
  const { bands, minutes } = weekStats(plan)
  const minute = point?.minute ?? 600
  const day = point?.day ?? 1
  return (
    <div className="space-week">
      <div className="space-caption">
        <CalendarDays size={15} />
        {duration(minutes)} scheduled · Local time
      </div>
      <div className="space-axis" aria-hidden="true">
        {['00', '06', '12', '18', '24'].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div
        className="space-days"
        role={select ? 'group' : undefined}
        aria-label={select ? 'Preview day' : undefined}
      >
        {dayOrder.map((d) => {
          const track = (
            <span className="space-track" aria-hidden="true">
              {bands[d].map(({ index, start, end }) => (
                <span
                  key={start}
                  className="space-band"
                  data-tone={index}
                  style={{ left: start / 14.4 + '%', width: (end - start) / 14.4 + '%' }}
                >
                  {end - start > 90 && index + 1}
                </span>
              ))}
              {point?.day === d && (
                <span className="space-needle" style={{ left: minute / 14.4 + '%' }} />
              )}
            </span>
          )
          const label = weekdays[d].slice(0, 3)
          return select ? (
            <button
              key={d}
              type="button"
              aria-pressed={point?.day === d}
              aria-label={'Preview ' + weekdays[d]}
              onClick={(event) => {
                // Keyboard selection keeps the exact time. A pointer on the
                // colored timeline can also pick an arbitrary minute.
                const box = event.currentTarget.lastElementChild!.getBoundingClientRect()
                const relative = (event.clientX - box.left) / box.width
                select({
                  day: d,
                  minute:
                    event.detail > 0 && relative >= 0 && relative <= 1
                      ? Math.min(1439, Math.floor(relative * 1440))
                      : minute,
                })
              }}
            >
              <span>{label}</span>
              {track}
            </button>
          ) : (
            <div key={d}>
              <span>{label}</span>
              {track}
            </div>
          )
        })}
      </div>
      {select && (
        <div className="space-time">
          <label>
            <Clock3 size={15} />
            <input
              type="time"
              aria-label="Preview time"
              value={clockLabel(minute)}
              onChange={(e) => {
                if (e.currentTarget.value)
                  select({ day, minute: Math.floor(e.currentTarget.valueAsNumber / 60000) })
              }}
            />
          </label>
          <input
            type="range"
            aria-label="Scrub preview time"
            min={0}
            max={1439}
            value={minute}
            aria-valuetext={clockLabel(minute)}
            onChange={(e) => select({ day, minute: e.currentTarget.valueAsNumber })}
          />
          <button
            onClick={() => {
              const time = new Date()
              select({ day: time.getDay(), minute: time.getHours() * 60 + time.getMinutes() })
            }}
          >
            Now
          </button>
        </div>
      )}
    </div>
  )
}
