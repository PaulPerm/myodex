import { useMemo, useState } from 'react'

const WEEKS = 26
const DAY_MS = 86400000

// local YYYY-MM-DD, so a 10pm workout lands on the right day
const dayKey = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`

const LEVELS = ['bg-surface-2', 'bg-accent-fill/30', 'bg-accent-fill/55', 'bg-accent-fill/80', 'bg-accent-fill']
const level = sets => (sets === 0 ? 0 : sets < 10 ? 1 : sets < 20 ? 2 : sets < 30 ? 3 : 4)

// history: [{ performed_at, set_count }] from GET /sessions
export default function Heatmap({ history }) {
  const [picked, setPicked] = useState(null)

  const { weeks, months, total, streak } = useMemo(() => {
    const byDay = {}
    for (const s of history) {
      const k = dayKey(new Date(s.performed_at))
      byDay[k] ??= { workouts: 0, sets: 0 }
      byDay[k].workouts += 1
      byDay[k].sets += s.set_count
    }

    const today = new Date()
    today.setHours(0, 0, 0, 0)
    // first column starts on a Sunday, last column is this week
    const start = new Date(today.getTime() - (today.getDay() + (WEEKS - 1) * 7) * DAY_MS)

    const weeks = []
    const months = []
    let total = 0
    for (let w = 0; w < WEEKS; w++) {
      const days = []
      for (let d = 0; d < 7; d++) {
        const date = new Date(start.getTime() + (w * 7 + d) * DAY_MS)
        const future = date > today
        const data = byDay[dayKey(date)] || { workouts: 0, sets: 0 }
        if (!future) total += data.workouts
        days.push({ date, future, ...data })
      }
      weeks.push(days)
      const first = days[0].date
      if (w === 0 || first.getDate() <= 7) {
        months.push({ col: w, label: first.toLocaleDateString(undefined, { month: 'short' }) })
      }
    }

    // week streak: consecutive weeks with a workout, counting back from this week
    // (an empty current week doesn't break it yet)
    let streak = 0
    for (let w = WEEKS - 1; w >= 0; w--) {
      const active = weeks[w].some(d => d.workouts > 0)
      if (active) streak++
      else if (w !== WEEKS - 1) break
    }

    return { weeks, months, total, streak }
  }, [history])

  return (
    <section className="rounded-xl bg-surface p-4">
      <div className="flex items-baseline justify-between mb-3">
        <p className="text-[15px] font-semibold text-label">
          {total} workout{total === 1 ? '' : 's'} <span className="font-normal text-label-2">in 6 months</span>
        </p>
        {streak > 0 && (
          <p className="text-[13px] text-label-2">{streak} week streak</p>
        )}
      </div>

      {/* month labels */}
      <div className="grid gap-[3px] mb-1" style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}>
        {months.map((m, i) => (
          <span
            key={i}
            className="text-[10px] text-label-3 whitespace-nowrap"
            style={{ gridColumnStart: m.col + 1 }}
          >
            {m.label}
          </span>
        ))}
      </div>

      {/* days: columns are weeks, rows are Sun..Sat */}
      <div
        className="grid grid-flow-col gap-[3px]"
        style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))`, gridTemplateRows: 'repeat(7, auto)' }}
      >
        {weeks.flat().map(d => (
          <button
            key={d.date.getTime()}
            type="button"
            disabled={d.future}
            onClick={() => setPicked(picked?.date.getTime() === d.date.getTime() ? null : d)}
            title={`${d.date.toDateString()}: ${d.sets} sets`}
            className={`aspect-square rounded-[2px] ${d.future ? 'invisible' : LEVELS[level(d.sets)]} ${
              picked?.date.getTime() === d.date.getTime() ? 'ring-2 ring-label' : ''
            }`}
          />
        ))}
      </div>

      <div className="flex items-center justify-between mt-3 min-h-5">
        <p className="text-[13px] text-label-2">
          {picked
            ? `${picked.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${
                picked.workouts ? `${picked.workouts} workout${picked.workouts > 1 ? 's' : ''} · ${picked.sets} sets` : 'Rest day'
              }`
            : 'Tap a day'}
        </p>
        <div className="flex items-center gap-[3px]" aria-hidden="true">
          <span className="text-[10px] text-label-3 mr-1">Less</span>
          {LEVELS.map(c => <span key={c} className={`w-2.5 h-2.5 rounded-[2px] ${c}`} />)}
          <span className="text-[10px] text-label-3 ml-1">More</span>
        </div>
      </div>
    </section>
  )
}