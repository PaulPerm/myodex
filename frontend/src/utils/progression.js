// Double progression, from last session's sets for one exercise.
// - every working set hit the top of the rep range -> add weight, restart at the bottom
// - some set fell below the range                  -> same weight, aim for the bottom
// - otherwise                                      -> same weight, one more rep
// See claude/workout-algorithm-spec.md ("Progression").

const KG_PER_LB = 0.45359237
const LOWER_BODY = new Set(['quadriceps', 'hamstring', 'gluteal', 'calves', 'adductor', 'abductors', 'lower-back'])

const fmt = n => String(Math.round(n * 10) / 10)

export function parseRange(reps) {
  const m = String(reps ?? '').match(/^\s*(\d+)\s*[-–]\s*(\d+)\s*$/)
  return m ? [Number(m[1]), Number(m[2])] : null
}

// ex: { prev: [{ kg, reps }], target, repsHint }
// Returns { kind: 'up' | 'reps' | 'hold', w, r, text } or null when there is nothing to go on.
export function suggestFor(ex, unit, fallbackReps = null) {
  if (!ex?.prev?.length) return null
  const range = parseRange(ex.repsHint || fallbackReps)
  if (!range) return null
  const [lo, hi] = range

  // working sets = the ones at last session's top weight (ignore lighter warm-ups)
  const topKg = Math.max(0, ...ex.prev.map(p => p.kg ?? 0))
  const working = topKg > 0 ? ex.prev.filter(p => (p.kg ?? 0) >= topKg - 0.01) : ex.prev
  const minReps = Math.min(...working.map(p => p.reps))

  const last = topKg > 0 ? (unit === 'kg' ? topKg : topKg / KG_PER_LB) : null
  const lower = LOWER_BODY.has(ex.target)
  const step = unit === 'kg' ? (lower ? 5 : 2.5) : (lower ? 10 : 5)

  if (minReps >= hi) {
    if (last == null) {
      return { kind: 'up', w: '', r: String(hi + 1), text: `Hit ${hi} on every set: go for ${hi + 1}+` }
    }
    const next = last + step
    return { kind: 'up', w: fmt(next), r: String(lo), text: `Hit ${hi} on every set: try ${fmt(next)} ${unit}` }
  }

  if (minReps < lo) {
    return {
      kind: 'hold',
      w: last == null ? '' : fmt(last),
      r: String(lo),
      text: last == null ? `Aim for ${lo}+ reps` : `Stay at ${fmt(last)} ${unit}, aim for ${lo}+ reps`,
    }
  }

  return {
    kind: 'reps',
    w: last == null ? '' : fmt(last),
    r: String(minReps + 1),
    text: last == null ? `Aim for ${minReps + 1} reps` : `Same weight, aim for ${minReps + 1} reps`,
  }
}