import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { API_URL } from '../api'
import { formatMuscle } from '../utils/muscles'

const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '')

const EQUIPMENT = {
  free_weight: 'Free weight',
  bodyweight: 'Bodyweight',
  machine: 'Machine',
  'body only': 'Bodyweight',
  'e-z curl bar': 'EZ bar',
}

// Bottom sheet (centered dialog on desktop) with how-to steps, photos and muscles.
export default function ExerciseSheet({ exerciseId, onClose }) {
  const [result, setResult] = useState({ id: null, data: null, error: false })
  const [frame, setFrame]   = useState(0)

  useEffect(() => {
    let alive = true
    fetch(`${API_URL}/exercises/${exerciseId}`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(data => alive && setResult({ id: exerciseId, data, error: false }))
      .catch(() => alive && setResult({ id: exerciseId, data: null, error: true }))
    return () => { alive = false }
  }, [exerciseId])

  // the photos are a start and an end position: flip between them like a demo
  const images = result.id === exerciseId ? result.data?.images || [] : []
  useEffect(() => {
    if (images.length < 2) return
    const t = setInterval(() => setFrame(f => (f + 1) % images.length), 1000)
    return () => clearInterval(t)
  }, [images.length])

  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const loading = result.id !== exerciseId
  const ex = loading ? null : result.data
  const tags = ex
    ? [cap(ex.difficulty), ex.equipment ? (EQUIPMENT[ex.equipment] ?? cap(ex.equipment)) : EQUIPMENT[ex.category], cap(ex.mechanic)].filter(Boolean)
    : []

  return (
    <div className="fixed inset-0 z-[65] flex items-end md:items-center justify-center bg-black/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ex?.name || 'Exercise'}
        onClick={e => e.stopPropagation()}
        className="w-full md:max-w-lg max-h-[88vh] overflow-y-auto overscroll-contain rounded-t-2xl md:rounded-2xl bg-bg pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
      >
        <div className="sticky top-0 z-10 bg-bg/90 backdrop-blur-xl flex items-start justify-between gap-3 px-4 pt-4 pb-3">
          <div className="min-w-0">
            <h2 className="text-[22px] font-bold tracking-tight text-label leading-tight">
              {ex?.name || (loading ? 'Loading...' : 'Exercise')}
            </h2>
            {tags.length > 0 && <p className="text-[13px] text-label-2 mt-1">{tags.join(' · ')}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="w-9 h-9 shrink-0 rounded-full bg-surface-2 flex items-center justify-center text-label-2">
            <X size={18} />
          </button>
        </div>

        <div className="px-4 flex flex-col gap-5">
          {result.error && !loading && (
            <p className="text-[15px] text-danger">Could not load this exercise.</p>
          )}

          {images.length > 0 && (
            <div className="relative rounded-xl overflow-hidden bg-white aspect-[4/3]">
              {images.map((src, i) => (
                <img
                  key={src}
                  src={src}
                  alt={i === 0 ? `${ex.name}, start position` : `${ex.name}, end position`}
                  loading="lazy"
                  className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-300 ${i === frame % images.length ? 'opacity-100' : 'opacity-0'}`}
                />
              ))}
              {images.length > 1 && (
                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/55 text-white text-[11px] font-semibold">
                  {frame % images.length === 0 ? 'Start' : 'End'}
                </span>
              )}
            </div>
          )}

          {ex && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-1.5">
                <span className="px-2.5 py-1 rounded-full bg-accent/15 text-accent text-[13px] font-semibold">
                  {formatMuscle(ex.target)}
                </span>
                {ex.secondary.map(m => (
                  <span key={m} className="px-2.5 py-1 rounded-full bg-surface-2 text-[13px] text-label-2">
                    {formatMuscle(m)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {ex && (
            ex.instructions.length > 0 ? (
              <ol className="flex flex-col gap-3">
                {ex.instructions.map((step, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="w-6 h-6 shrink-0 rounded-full bg-surface-2 flex items-center justify-center text-[13px] font-semibold text-label-2 tabular-nums">
                      {i + 1}
                    </span>
                    <p className="text-[15px] leading-relaxed text-label">{step}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[15px] text-label-3">No step-by-step instructions for this one yet.</p>
            )
          )}
        </div>
      </div>
    </div>
  )
}