import { useState, useRef } from 'react'
import MusclePanel from '../components/MusclePanel'
import SwipeRow, { ConfirmDialog } from '../components/SwipeRow'
import { normalizeMuscle, formatMuscle, toMapMuscles } from '../utils/muscles'
import { ChevronLeft, ChevronRight, ChevronDown, Search, X, Flame, GripVertical, Trash2, Info } from 'lucide-react'
import ExerciseSheet from '../components/ExerciseSheet'
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, useSortable, arrayMove, verticalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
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

const roundBtn = 'w-10 h-10 shrink-0 rounded-full bg-surface-2 flex items-center justify-center text-accent disabled:opacity-30 disabled:cursor-not-allowed'

const fmtRest = s => (s < 120 ? `${s}s` : `${Math.round((s / 60) * 2) / 2} min`)
const fmtReps = r => String(r).replace('-', '–')

// same estimate the backend uses: ~40s per set + rest, +5 min warm-up on main lifts
const estMinutes = items =>
  Math.round(items.reduce((t, e) => t + e.sets * (40 + e.rest_sec) + (e.warmup?.length ? 300 : 0), 0) / 60)

let nextUid = 1

// Keep the slot's prescription (and its drag id) when the exercise in it changes.
const intoSlot = (slot, ex) => ({
  ...ex,
  uid: slot.uid,
  for_muscle: slot.for_muscle,
  sets: slot.sets,
  reps: slot.reps,
  rir: slot.rir,
  rest_sec: slot.rest_sec,
  warmup: slot.warmup,
  tier: slot.tier,
  pattern: ex.pattern ?? slot.pattern,
})

export default function WorkoutBuilder({ onBack, onStarted, onSaved, onSignIn }) {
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
  const [openUid, setOpenUid]         = useState(null)   // expanded card
  const [searching, setSearching]     = useState(false)
  const [query, setQuery]             = useState('')
  const [workoutName, setWorkoutName] = useState('')
  const [saving, setSaving]           = useState(false)
  const [saveError, setSaveError]     = useState(null)
  const [infoId, setInfoId]           = useState(null)   // exercise whose how-to sheet is open
  const resultsRef = useRef(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const focus = selected.includes(priority) ? priority : null
  const items = workout?.exercises || []

  // isolation dragged above a main lift for the same muscle
  const outOfOrder = items.some((a, i) =>
    a.tier >= 3 && items.slice(i + 1).some(b => b.tier === 1 && b.for_muscle === a.for_muscle)
  )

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
    setSaveError(null)
    setOpenUid(null)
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
      data.exercises = (data.exercises || []).map(e => ({ ...e, uid: nextUid++ }))
      setWorkout(data)
      loadPools([...new Set(data.exercises.map(e => e.for_muscle))])
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
    } catch {
      setError('Could not build the workout. Is the backend running?')
    } finally {
      setLoading(false)
    }
  }

  const setItems = fn => setWorkout(prev => ({ ...prev, exercises: fn(prev.exercises) }))

  function replaceExercise(uid, replacement) {
    setItems(list => list.map(e => (e.uid === uid ? intoSlot(e, replacement) : e)))
  }

  function removeExercise(uid) {
    setItems(list => list.filter(e => e.uid !== uid))
    if (openUid === uid) setOpenUid(null)
  }

  function onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    setItems(list => {
      const from = list.findIndex(e => e.uid === active.id)
      const to = list.findIndex(e => e.uid === over.id)
      return arrayMove(list, from, to)
    })
  }

  // What a slot can cycle through: same movement pattern and a similar tier,
  // so a squat slot never turns into a leg extension.
  function optionsFor(slot) {
    const usedElsewhere = new Set(items.filter(e => e.uid !== slot.uid).map(e => e.id))
    const pool = (pools[slot.for_muscle] || []).filter(e => !usedElsewhere.has(e.id))
    const near = e => e.tier != null && Math.abs(e.tier - slot.tier) <= 1
    let opts = pool.filter(e => e.pattern === slot.pattern && near(e))
    if (opts.length < 2) opts = pool.filter(near)
    if (!opts.some(e => e.id === slot.id)) opts.unshift(slot)
    return opts
  }

  function step(slot, dir) {
    const opts = optionsFor(slot)
    if (opts.length < 2) return
    const cur = opts.findIndex(e => e.id === slot.id)
    replaceExercise(slot.uid, opts[(cur + dir + opts.length) % opts.length])
  }

  function toggleCard(uid) {
    setOpenUid(openUid === uid ? null : uid)
    setSearching(false)
    setQuery('')
  }

  async function openSearch() {
    setSearching(s => !s)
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

  function searchResults(slot) {
    const used = new Set(items.map(e => e.id))
    const q = query.trim().toLowerCase()
    return (allExercises || [])
      .filter(e => !used.has(e.id) && (!q || e.name.toLowerCase().includes(q)))
      .sort((a, b) => (b.target === slot.for_muscle) - (a.target === slot.for_muscle)) // this muscle first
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
    setSaveError(null)
    try {
      const saved = await apiFetch('/saved-workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: workoutName.trim() || defaultName(),
          goal: workout.goal,
          preset: workout.preset,
          blocks: [{ muscle: 'all', exercises: items.map(slim) }],
        }),
      })
      onSaved(saved)
    } catch (err) {
      setSaveError(err.message)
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
          <p className="text-[15px] text-label-2 px-1 mb-1">
            {items.length} exercises · ~{estMinutes(items)} min
          </p>
          <p className="text-[13px] text-label-3 px-1 mb-4">
            Tap to swap · drag <GripVertical size={12} className="inline -mt-0.5" /> to reorder · swipe left to remove
          </p>

          {outOfOrder && (
            <p className="text-[13px] text-label-2 px-4 py-2 mb-3 rounded-xl bg-surface-2">
              Heavy compounds usually go first, before isolations for the same muscle.
            </p>
          )}

          {items.length === 0 && (
            <p className="text-[15px] text-label-3 px-1">No exercises. Rebuild or try other muscles.</p>
          )}

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={items.map(e => e.uid)} strategy={verticalListSortingStrategy}>
              <div className="flex flex-col gap-2">
                {items.map(ex => (
                  <SlotCard
                    key={ex.uid}
                    ex={ex}
                    open={openUid === ex.uid}
                    onToggle={() => toggleCard(ex.uid)}
                    opts={pools[ex.for_muscle] ? optionsFor(ex) : [ex]}
                    onStep={dir => step(ex, dir)}
                    onRemove={() => removeExercise(ex.uid)}
                    onInfo={() => setInfoId(ex.id)}
                    searching={searching}
                    onSearch={openSearch}
                    query={query}
                    setQuery={setQuery}
                    results={allExercises ? searchResults(ex) : null}
                    onPick={r => { replaceExercise(ex.uid, r); setSearching(false) }}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>

          {items.length > 0 && (
            <div className="flex flex-col gap-3 mt-5">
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
                    onChange={e => { setWorkoutName(e.target.value); setSaveError(null) }}
                    placeholder={defaultName()}
                    maxLength={100}
                    aria-label="Workout name"
                    className="flex-1 min-w-0 bg-transparent text-[17px] text-label outline-none"
                  />
                  <button
                    onClick={saveWorkout}
                    disabled={saving}
                    className="h-10 px-4 rounded-lg bg-surface-2 text-accent text-[15px] font-semibold disabled:opacity-40"
                  >
                    {saving ? 'Saving...' : 'Save'}
                  </button>
                </div>
              ) : (
                <button onClick={onSignIn} className="h-11 text-[15px] text-accent">
                  Sign in to save this workout for later
                </button>
              )}
              {saveError && <p className="text-[13px] text-danger px-1">{saveError}</p>}
            </div>
          )}
        </section>
      )}

      {infoId && <ExerciseSheet exerciseId={infoId} onClose={() => setInfoId(null)} />}
    </div>
  )
}

function SlotCard({ ex, open, onToggle, opts, onStep, onRemove, onInfo, searching, onSearch, query, setQuery, results, onPick }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: ex.uid })
  const [confirming, setConfirming] = useState(false)

  const pos = opts.findIndex(e => e.id === ex.id) + 1
  const canStep = opts.length > 1

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-xl overflow-hidden bg-surface ${isDragging ? 'relative z-10 shadow-xl opacity-90' : ''}`}
    >
      <SwipeRow
        onDelete={onRemove}
        confirmTitle="Remove exercise?"
        confirmText={`${ex.name} will be removed from this workout.`}
      >
        <div className="flex items-center">
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Reorder ${ex.name}`}
            className="w-10 self-stretch shrink-0 flex items-center justify-center text-label-3 cursor-grab active:cursor-grabbing touch-none"
          >
            <GripVertical size={18} />
          </button>
          <button onClick={onToggle} className="flex-1 min-w-0 min-h-16 py-3 pr-3 flex items-center gap-3 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold text-label leading-snug">{ex.name}</span>
              <span className="block text-[13px] text-label-2 mt-0.5 tabular-nums">
                {ex.sets} × {fmtReps(ex.reps)} · {fmtRest(ex.rest_sec)} rest
                {ex.warmup?.length > 0 && <> · <Flame size={12} className="inline -mt-0.5" /> warm up</>}
              </span>
            </span>
            <ChevronDown size={18} className={`text-label-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </SwipeRow>

      {open && (
        <div className="border-t border-separator px-3 py-3 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <button onClick={() => onStep(-1)} disabled={!canStep} className={roundBtn} aria-label="Previous exercise">
              <ChevronLeft size={20} />
            </button>
            <span className="flex-1 text-center text-[13px] text-label-2 tabular-nums">
              {canStep ? `Swap · ${pos} of ${opts.length}` : 'No similar swaps'}
            </span>
            <button onClick={() => onStep(1)} disabled={!canStep} className={roundBtn} aria-label="Next exercise">
              <ChevronRight size={20} />
            </button>
          </div>

          <div className="flex gap-2">
            <button onClick={onSearch} className="flex-1 h-10 rounded-lg bg-surface-2 flex items-center justify-center gap-1.5 text-[15px] text-accent">
              <Search size={15} /> Search
            </button>
            <button onClick={onInfo} className="flex-1 h-10 rounded-lg bg-surface-2 flex items-center justify-center gap-1.5 text-[15px] text-accent">
              <Info size={15} /> How to
            </button>
            <button onClick={() => setConfirming(true)} className="flex-1 h-10 rounded-lg bg-surface-2 flex items-center justify-center gap-1.5 text-[15px] text-danger">
              <Trash2 size={15} /> Remove
            </button>
          </div>

          {searching && (
            <div>
              <div className="h-10 rounded-xl bg-surface-2 flex items-center gap-2 px-3 mb-2">
                <Search size={16} className="text-label-3 shrink-0" />
                <input
                  autoFocus
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Search any exercise"
                  className="flex-1 min-w-0 bg-transparent text-[17px] text-label outline-none"
                />
              </div>
              {!results ? (
                <p className="text-[15px] text-label-3 p-2">Loading...</p>
              ) : (
                <div className="flex flex-col max-h-60 overflow-y-auto divide-y divide-separator">
                  {results.map(r => (
                    <button key={r.id} onClick={() => onPick(r)} className="min-h-12 px-2 py-2 text-left active:bg-surface-2">
                      <span className="block text-[17px] text-label">{r.name}</span>
                      <span className="block text-[13px] text-label-3">{formatMuscle(r.target)}</span>
                    </button>
                  ))}
                  {results.length === 0 && <p className="text-[15px] text-label-3 p-2">No matches</p>}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {confirming && (
        <ConfirmDialog
          title="Remove exercise?"
          text={`${ex.name} will be removed from this workout.`}
          confirmLabel="Remove"
          onCancel={() => setConfirming(false)}
          onConfirm={() => { setConfirming(false); onRemove() }}
        />
      )}
    </div>
  )
}
