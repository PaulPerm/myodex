import { useState, useRef } from 'react'
import ExerciseCard from '../components/ExerciseCard'
import MusclePanel from '../components/MusclePanel'
import { normalizeMuscle, formatMuscle, toMapMuscles } from '../utils/muscles'
import { ChevronLeft, ChevronRight, Search, X, Flame } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useSession } from '../context/SessionContext'
import { apiFetch, API_URL } from '../api'

const GOALS = [
  { key: 'strength',    label: 'Strength' },
  { key: 'hypertrophy', label: 'Hypertrophy' },
  { key: 'endurance',   label: 'Endurance' },
]

const LEVELS = [
  { key: 'beginner',     label: 'Beginner' },
  { key: 'intermediate', label: 'Intermediate' },
  { key: 'advanced',     label: 'Advanced' },
]

const TIMES = [30, 45, 60, 90]

const segment = active =>
  `flex-1 h-9 rounded-[7px] text-[13px] font-semibold transition-colors ${
    active ? 'bg-surface-3 text-label shadow-sm' : 'text-label-2'
  }`

const sectionLabel = 'text-[13px] uppercase tracking-wide text-label-3 px-1 mb-2'

const roundBtn = 'w-11 h-11 shrink-0 rounded-full bg-surface flex items-center justify-center text-accent active:bg-surface-2 disabled:opacity-30 disabled:cursor-not-allowed'

const fmtRest = s => (s < 120 ? `${s}s` : `${Math.round((s / 60) * 2) / 2} min`)
const fmtReps = r => String(r).replace('-', '–')

// Keep the slot's prescription when the exercise in it changes.
const intoSlot = (slot, ex) => ({
  ...ex,
  for_muscle: slot.for_muscle,
  sets: slot.sets,
  reps: slot.reps,
  rir: slot.rir,
  rest_sec: slot.rest_sec,
  warmup: slot.warmup,
  order: slot.order,
  tier: slot.tier,
  pattern: ex.pattern ?? slot.pattern,
})

export default function WorkoutBuilder({ onBack, onStarted, onSignIn }) {
  const { user } = useAuth()
  const { draft, start, setExpanded } = useSession()
  const [view, setView]               = useState('anterior')
  const [selected, setSelected]       = useState([])
  const [goal, setGoal]               = useState('hypertrophy')
  const [experience, setExperience]   = useState('intermediate')
  const [time, setTime]               = useState(60)
  const [priority, setPriority]       = useState(null)
  const [workout, setWorkout]         = useState(null)
  const [loading, setLoading]         = useState(false)
  const [error, setError]             = useState(null)
  const [pools, setPools]             = useState({})     // muscle -> its exercises
  const [allExercises, setAll]        = useState(null)   // for search
  const [searchIdx, setSearchIdx]     = useState(null)   // slot being searched
  const [query, setQuery]             = useState('')
  const [workoutName, setWorkoutName] = useState('')
  const [saving, setSaving]           = useState(false)
  const [saveMsg, setSaveMsg]         = useState(null)
  const resultsRef = useRef(null)

  const focus = selected.includes(priority) ? priority : null
  const items = workout?.exercises || []

  function toggleMuscle(muscleData) {
    const slug = normalizeMuscle(muscleData.muscle)
    if (!slug) return
    setSelected(prev => prev.includes(slug) ? prev.filter(m => m !== slug) : [...prev, slug])
  }

  async function loadPools(muscles) {
    const entries = await Promise.all(muscles.map(async m => {
      try {
        const res = await fetch(`${API_URL}/muscles/${m}/exercises?curated=true`)
        const json = await res.json()
        return [m, json.primary || []]
      } catch {
        return [m, []]
      }
    }))
    setPools(Object.fromEntries(entries))
  }

  async function generate() {
    setLoading(true)
    setError(null)
    setSaveMsg(null)
    setSearchIdx(null)
    try {
      const res = await fetch(`${API_URL}/workouts/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          muscles: selected,
          goal,
          categories: [],
          experience,
          time_budget_min: time,
          priority_muscle: focus,
        }),
      })
      if (!res.ok) throw new Error()
      const data = await res.json()
      setWorkout(data)
      loadPools([...new Set((data.exercises || []).map(e => e.for_muscle))])
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
    } catch {
      setError('Could not build the workout. Is the backend running?')
    } finally {
      setLoading(false)
    }
  }

  function replaceExercise(idx, replacement) {
    setSaveMsg(null)
    setWorkout(prev => ({
      ...prev,
      exercises: prev.exercises.map((e, i) => (i === idx ? intoSlot(e, replacement) : e)),
    }))
  }

  // What this slot can cycle through: same movement pattern and a similar tier,
  // so a squat slot never turns into a leg extension.
  function optionsFor(idx) {
    const slot = items[idx]
    const usedElsewhere = new Set(items.filter((_, i) => i !== idx).map(e => e.id))
    const pool = (pools[slot.for_muscle] || []).filter(e => !usedElsewhere.has(e.id))
    const near = e => e.tier != null && Math.abs(e.tier - slot.tier) <= 1
    let opts = pool.filter(e => e.pattern === slot.pattern && near(e))
    if (opts.length < 2) opts = pool.filter(near)
    if (!opts.some(e => e.id === slot.id)) opts.unshift(slot)
    return opts
  }

  function step(idx, dir) {
    const opts = optionsFor(idx)
    if (opts.length < 2) return
    const cur = opts.findIndex(e => e.id === items[idx].id)
    replaceExercise(idx, opts[(cur + dir + opts.length) % opts.length])
  }

  async function openSearch(idx) {
    if (searchIdx === idx) return setSearchIdx(null)
    setSearchIdx(idx)
    setQuery('')
    if (!allExercises) {
      try {
        const res = await fetch(`${API_URL}/exercises`)
        setAll(await res.json())
      } catch {
        setAll([])
      }
    }
  }

  function searchResults(idx) {
    const used = new Set(items.map(e => e.id))
    const muscle = items[idx].for_muscle
    const q = query.trim().toLowerCase()
    return (allExercises || [])
      .filter(e => !used.has(e.id) && (!q || e.name.toLowerCase().includes(q)))
      .sort((a, b) => (b.target === muscle) - (a.target === muscle)) // this muscle first
      .slice(0, 8)
  }

  const defaultName = () =>
    [...new Set(items.map(e => e.for_muscle))].map(formatMuscle).join(' + ').slice(0, 100)

  const slim = e => ({
    id: e.id, name: e.name, target: e.target, category: e.category, difficulty: e.difficulty,
    sets: e.sets, reps: e.reps, rest_sec: e.rest_sec,
  })

  async function startWorkout() {
    if (draft) return setExpanded(true) // one workout at a time
    await start(workoutName.trim() || defaultName(), items.map(slim), { setCount: 3 })
    onStarted()
  }

  async function saveWorkout() {
    setSaving(true)
    setSaveMsg(null)
    try {
      await apiFetch('/saved-workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: workoutName.trim() || defaultName(),
          goal: workout.goal,
          preset: workout.preset,
          blocks: [{ muscle: 'all', exercises: items.map(slim) }],
        }),
      })
      setSaveMsg({ ok: true, text: 'Saved to My workouts' })
    } catch (err) {
      setSaveMsg({ ok: false, text: err.message })
    } finally {
      setSaving(false)
    }
  }

  const mapData = selected.length ? [{ name: 'Selected', muscles: toMapMuscles(selected) }] : []

  return (
    <div className="px-4 pt-2 md:pt-6 max-w-xl mx-auto flex flex-col gap-6">

      <div>
        <button onClick={onBack} className="h-11 -ml-2 pr-2 flex items-center text-[17px] text-accent">
          <ChevronLeft size={26} /> Train
        </button>
        <h1 className="text-[34px] font-bold tracking-tight text-label">Build a workout</h1>
      </div>

      {/* Muscles */}
      <section>
        <p className={sectionLabel}>What are you training?</p>
        <div className="rounded-2xl bg-surface p-4">
          <MusclePanel
            view={view}
            setView={setView}
            data={mapData}
            handleMuscleClick={toggleMuscle}
            hint="Tap muscles to select them"
          />
          {selected.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-4">
              {selected.map(m => (
                <button
                  key={m}
                  onClick={() => toggleMuscle({ muscle: m })}
                  className="flex items-center gap-1.5 h-9 pl-3 pr-2 rounded-full bg-accent/15 text-accent text-[15px] font-semibold"
                >
                  {formatMuscle(m)} <X size={14} strokeWidth={2.5} />
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Settings */}
      <section className="flex flex-col gap-4">
        <div>
          <p className={sectionLabel}>Goal</p>
          <div className="flex p-0.5 rounded-[9px] bg-surface-2">
            {GOALS.map(g => (
              <button key={g.key} onClick={() => setGoal(g.key)} className={segment(goal === g.key)}>{g.label}</button>
            ))}
          </div>
        </div>

        <div>
          <p className={sectionLabel}>Experience</p>
          <div className="flex p-0.5 rounded-[9px] bg-surface-2">
            {LEVELS.map(l => (
              <button key={l.key} onClick={() => setExperience(l.key)} className={segment(experience === l.key)}>{l.label}</button>
            ))}
          </div>
        </div>

        <div>
          <p className={sectionLabel}>Time</p>
          <div className="flex p-0.5 rounded-[9px] bg-surface-2">
            {TIMES.map(t => (
              <button key={t} onClick={() => setTime(t)} className={segment(time === t)}>{t} min</button>
            ))}
          </div>
        </div>

        {selected.length > 1 && (
          <div>
            <p className={sectionLabel}>Focus muscle (optional)</p>
            <div className="flex flex-wrap gap-2">
              {selected.map(m => (
                <button
                  key={m}
                  onClick={() => setPriority(focus === m ? null : m)}
                  className={`h-9 px-3 rounded-full text-[15px] font-semibold ${
                    focus === m ? 'bg-accent-fill text-on-accent' : 'bg-surface text-label-2'
                  }`}
                >
                  {formatMuscle(m)}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <div className="flex flex-col gap-2">
        <button
          onClick={generate}
          disabled={selected.length === 0 || loading}
          className={`h-[52px] rounded-xl text-[17px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed ${
            workout ? 'bg-surface text-accent' : 'bg-accent-fill text-on-accent active:opacity-80'
          }`}
        >
          {loading ? 'Building...' : workout ? 'Rebuild' : selected.length ? 'Build workout' : 'Pick a muscle first'}
        </button>
        {error && <p className="text-[13px] text-danger text-center">{error}</p>}
      </div>

      {/* Result */}
      {workout && (
        <section ref={resultsRef} className="scroll-mt-16 flex flex-col">
          <h2 className="text-[22px] font-bold tracking-tight text-label px-1">Your workout</h2>
          <p className="text-[15px] text-label-2 px-1 mb-4">
            {items.length} exercises · ~{workout.est_minutes} min
          </p>

          {items.length === 0 && (
            <p className="text-[15px] text-label-3 px-1">No exercises found. Try other muscles or equipment.</p>
          )}

          {items.map((ex, i) => {
            const opts = pools[ex.for_muscle] ? optionsFor(i) : [ex]
            const pos = opts.findIndex(e => e.id === ex.id) + 1
            const canStep = opts.length > 1
            return (
              <div key={`${ex.order}-${i}`} className="mb-3">
                <div className="flex items-baseline justify-between px-1 mb-1">
                  <span className="text-[13px] uppercase tracking-wide text-label-3">
                    {i + 1} · {formatMuscle(ex.for_muscle)}
                  </span>
                  <span className="text-[13px] text-label-2 tabular-nums">
                    {ex.sets} × {fmtReps(ex.reps)} · {fmtRest(ex.rest_sec)} rest
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button onClick={() => step(i, -1)} disabled={!canStep} className={roundBtn} aria-label="Previous exercise">
                    <ChevronLeft size={20} />
                  </button>
                  <div className="flex-1 min-w-0 [&>button]:mb-0">
                    <ExerciseCard exercise={ex} onClick={() => openSearch(i)} />
                  </div>
                  <button onClick={() => step(i, 1)} disabled={!canStep} className={roundBtn} aria-label="Next exercise">
                    <ChevronRight size={20} />
                  </button>
                </div>

                <div className="flex items-center justify-center gap-3 h-8">
                  {ex.warmup?.length > 0 && (
                    <span className="flex items-center gap-1 text-[13px] text-label-3"><Flame size={13} /> Warm up first</span>
                  )}
                  {canStep && <span className="text-[13px] text-label-3 tabular-nums">{pos} of {opts.length}</span>}
                  <button onClick={() => openSearch(i)} className="h-8 flex items-center gap-1 text-[13px] text-accent">
                    <Search size={13} /> Search
                  </button>
                </div>

                {searchIdx === i && (
                  <div className="rounded-2xl bg-surface p-3 mb-3">
                    <div className="flex items-center gap-2 mb-2">
                      <div className="flex-1 min-w-0 h-10 rounded-xl bg-surface-2 flex items-center gap-2 px-3">
                        <Search size={16} className="text-label-3 shrink-0" />
                        <input
                          autoFocus
                          value={query}
                          onChange={e => setQuery(e.target.value)}
                          placeholder="Search any exercise"
                          className="flex-1 min-w-0 bg-transparent text-[17px] text-label outline-none"
                        />
                      </div>
                      <button onClick={() => setSearchIdx(null)} className="h-11 px-2 text-[17px] text-accent">Cancel</button>
                    </div>
                    {!allExercises ? (
                      <p className="text-[15px] text-label-3 p-2">Loading...</p>
                    ) : (
                      <div className="flex flex-col max-h-60 overflow-y-auto divide-y divide-separator">
                        {searchResults(i).map(r => (
                          <button
                            key={r.id}
                            onClick={() => { replaceExercise(i, r); setSearchIdx(null) }}
                            className="min-h-12 px-2 py-2 text-left active:bg-surface-2"
                          >
                            <span className="block text-[17px] text-label">{r.name}</span>
                            <span className="block text-[13px] text-label-3">{formatMuscle(r.target)}</span>
                          </button>
                        ))}
                        {searchResults(i).length === 0 && (
                          <p className="text-[15px] text-label-3 p-2">No matches</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          {items.length > 0 && (
            <div className="flex flex-col gap-3 mt-2">
              <button
                onClick={startWorkout}
                className="h-[52px] rounded-xl bg-accent-fill text-on-accent text-[17px] font-semibold active:opacity-80"
              >
                {draft ? 'Resume current workout' : 'Start workout'}
              </button>

              {user ? (
                <div className="rounded-xl bg-surface flex items-center gap-2 pl-4 pr-1.5 h-[52px]">
                  <input
                    value={workoutName}
                    onChange={e => { setWorkoutName(e.target.value); setSaveMsg(null) }}
                    placeholder={defaultName()}
                    maxLength={100}
                    aria-label="Workout name"
                    className="flex-1 min-w-0 bg-transparent text-[17px] text-label outline-none"
                  />
                  <button
                    onClick={saveWorkout}
                    disabled={saving || saveMsg?.ok}
                    className="h-10 px-4 rounded-lg bg-surface-2 text-accent text-[15px] font-semibold disabled:opacity-40"
                  >
                    {saving ? 'Saving...' : saveMsg?.ok ? 'Saved' : 'Save'}
                  </button>
                </div>
              ) : (
                <button onClick={onSignIn} className="h-11 text-[15px] text-accent">
                  Sign in to save this workout for later
                </button>
              )}
              {saveMsg && !saveMsg.ok && <p className="text-[13px] text-danger px-1">{saveMsg.text}</p>}
            </div>
          )}
        </section>
      )}
    </div>
  )
}