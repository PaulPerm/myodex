"""Science-based workout generator.

Pure function: takes a pool of labelled exercises (plain dicts) and returns an
ordered workout with a per-exercise prescription. No database access here, so
it is easy to unit test. See claude/workout-algorithm-spec.md for the rules.
"""
import random

GOALS = ("strength", "hypertrophy", "endurance")
EXPERIENCE = ("beginner", "intermediate", "advanced")

LARGE = {"chest", "upper-back", "lower-back", "quadriceps", "hamstring", "gluteal"}

# Larger / more systemic muscles go first within a tier.
SIZE_RANK = {
    "quadriceps": 0, "hamstring": 1, "gluteal": 1, "upper-back": 2, "lower-back": 2,
    "chest": 3, "front-deltoids": 4, "back-deltoids": 5, "trapezius": 5,
    "triceps": 6, "biceps": 6, "adductor": 7, "abductors": 7, "calves": 7,
    "forearm": 8, "abs": 9, "obliques": 9,
}

# Compound movement patterns that cover each muscle (step 2: anchors).
MUSCLE_PATTERNS = {
    "quadriceps": ["squat", "lunge"],
    "hamstring": ["hinge"],
    "gluteal": ["hip_thrust", "hinge"],
    "lower-back": ["hinge"],
    "chest": ["horizontal_push"],
    "front-deltoids": ["vertical_push"],
    "upper-back": ["vertical_pull", "horizontal_pull"],
    "adductor": ["squat"],
    "abs": ["core"],
    "obliques": ["core"],
}

# Fractional sets to aim for per selected muscle in one session: (large, small).
BUDGET = {
    "strength": (6, 4),
    "hypertrophy": (8, 5),
    "endurance": (5, 4),
}
EXPERIENCE_VOLUME = {"beginner": 0.75, "intermediate": 1.0, "advanced": 1.25}

# Prescription by goal and tier: (sets, reps, rir, rest_sec). Tier 4 = core.
PRESCRIPTIONS = {
    "strength": {
        1: (4, "3-5", "1-2", 240),
        2: (3, "5-8", "2", 150),
        3: (3, "8-12", "1-2", 90),
        4: (2, "8-12", "2", 60),
    },
    "hypertrophy": {
        1: (3, "6-10", "1-2", 150),
        2: (3, "8-12", "1-2", 120),
        3: (3, "10-15", "0-1", 75),
        4: (3, "10-15", "1-2", 60),
    },
    "endurance": {
        1: (3, "12-15", "2", 75),
        2: (3, "15-20", "2", 50),
        3: (3, "15-25", "1-2", 40),
        4: (3, "15-25", "1-2", 30),
    },
}

# Tier preference for anchor compounds.
ANCHOR_TIERS = {"strength": (1, 2), "hypertrophy": (1, 2), "endurance": (2, 1)}

WARMUP = [
    {"label": "Empty bar", "pct": 0, "reps": 10},
    {"label": "~40%", "pct": 40, "reps": 8},
    {"label": "~60%", "pct": 60, "reps": 5},
    {"label": "~80%", "pct": 80, "reps": 3},
]
WORK_SEC_PER_SET = 40
WARMUP_SEC = 300
MAX_EXERCISES_PER_MUSCLE = 4


def _hits(ex, muscle):
    if ex["target"] == muscle:
        return 1.0
    if muscle in ex.get("secondary") or []:
        return 0.5
    return 0.0


def _sets_for(goal, tier, experience):
    sets = PRESCRIPTIONS[goal][tier][0]
    if experience == "beginner":
        sets = max(2, sets - 1)
    return sets


def _est_seconds(item):
    secs = item["sets"] * (WORK_SEC_PER_SET + item["rest_sec"])
    if item["warmup"]:
        secs += WARMUP_SEC
    return secs


def generate(
    pool,
    muscles,
    goal="hypertrophy",
    categories=None,
    experience="intermediate",
    time_budget_min=60,
    priority_muscle=None,
    rng=None,
):
    """Build a workout.

    pool: list of exercise dicts with id, name, target, secondary, category,
          difficulty, pattern, tier, fatigue, stretch_bias. Unlabelled
          exercises (tier None) are ignored.
    Returns {"exercises": [...ordered with prescriptions], "est_minutes": int}.
    """
    rng = rng or random.Random()
    goal = goal if goal in GOALS else "hypertrophy"
    experience = experience if experience in EXPERIENCE else "intermediate"
    muscles = [m.lower() for m in dict.fromkeys(muscles)]
    if priority_muscle in muscles:
        muscles.remove(priority_muscle)
        muscles.insert(0, priority_muscle)
    else:
        priority_muscle = None
    # priority first, then big muscles first
    muscles[1 if priority_muscle else 0:] = sorted(
        muscles[1 if priority_muscle else 0:], key=lambda m: SIZE_RANK.get(m, 9)
    )

    # ── filter the pool ──
    candidates = [
        e for e in pool
        if e.get("tier") is not None
        and (not categories or e["category"] in categories)
        and not (experience == "beginner" and e.get("difficulty") == "advanced")
    ]
    # random tiebreak value per exercise, fixed for this run
    jitter = {e["id"]: rng.random() for e in candidates}

    picked = []           # list of (exercise, for_muscle)
    used_ids = set()
    used_patterns = set()
    credit = {m: 0.0 for m in muscles}
    per_muscle = {m: 0 for m in muscles}
    vol = EXPERIENCE_VOLUME[experience]
    budget = {
        m: BUDGET[goal][0 if m in LARGE else 1] * vol * (1.25 if m == priority_muscle else 1)
        for m in muscles
    }

    def heavy_taken():
        return any(e.get("fatigue") == 3 for e, _ in picked)

    def tier1_count():
        return sum(1 for e, _ in picked if e["tier"] == 1)

    def allowed(e):
        if e["id"] in used_ids:
            return False
        if e.get("fatigue") == 3 and heavy_taken():
            return False  # only one heavy axial lift per session
        if e["tier"] == 1:
            limit = 1 if experience == "beginner" else 2 if goal == "strength" else 3
            if tier1_count() >= limit:
                return False
        return True

    def add(e, muscle):
        picked.append((e, muscle))
        used_ids.add(e["id"])
        used_patterns.add(e["pattern"])
        per_muscle[muscle] += 1
        sets = _sets_for(goal, e["tier"], experience)
        for m in muscles:
            credit[m] += sets * _hits(e, m)

    # ── step 2: anchor compounds ──
    tier_pref = ANCHOR_TIERS[goal]
    for m in muscles:
        for pattern in MUSCLE_PATTERNS.get(m, []):
            if pattern == "core" or pattern in used_patterns:
                continue
            if credit[m] >= budget[m]:
                break
            opts = [e for e in candidates
                    if e["pattern"] == pattern and _hits(e, m) and allowed(e)]
            if not opts:
                continue
            best = min(opts, key=lambda e: (
                tier_pref.index(e["tier"]) if e["tier"] in tier_pref else 9,
                e["target"] != m,
                experience == "beginner" and e["category"] == "free_weight",
                not e.get("stretch_bias"),
                jitter[e["id"]],
            ))
            add(best, m)

    # ── side delts: presses barely hit them, so shoulder days always get a lateral raise ──
    if "front-deltoids" in muscles and goal != "strength":
        opts = [e for e in candidates if "lateral raise" in e["name"].lower() and allowed(e)]
        if opts:
            add(min(opts, key=lambda e: jitter[e["id"]]), "front-deltoids")

    # ── step 4: fill gaps (isolations first, then more compounds, core for abs) ──
    for m in muscles:
        while credit[m] < budget[m] and per_muscle[m] < MAX_EXERCISES_PER_MUSCLE:
            opts = [e for e in candidates if e["target"] == m and allowed(e)]
            if not opts:
                break
            # big muscles get a second compound after their first isolation
            iso_count = sum(1 for e, mm in picked if mm == m and e["tier"] >= 3)
            prefer_compound = m in LARGE and iso_count >= 1
            best = min(opts, key=lambda e: (
                (e["tier"] != 2) if prefer_compound else {3: 0, 4: 0, 2: 1, 1: 2}[e["tier"]],
                e["pattern"] in used_patterns and e["tier"] < 3,
                not e.get("stretch_bias"),
                jitter[e["id"]],
            ))
            add(best, m)

    # ── step 5: prescriptions ──
    items = []
    for e, m in picked:
        sets, reps, rir, rest = PRESCRIPTIONS[goal][e["tier"]]
        items.append({
            **e,
            "for_muscle": m,
            "sets": _sets_for(goal, e["tier"], experience),
            "reps": reps,
            "rir": rir,
            "rest_sec": rest,
            "warmup": WARMUP if e["tier"] == 1 and goal != "endurance" else [],
        })

    # ── step 6: order ──
    def sort_key(it):
        return (
            it["tier"],                                  # 1 → 2 → 3 → core
            it["for_muscle"] != priority_muscle,         # priority muscle to top of its tier
            -(it.get("fatigue") or 1),                   # heaviest first within a tier
            SIZE_RANK.get(it["target"], 9),              # big muscles first
            it["name"],
        )
    items.sort(key=sort_key)

    # ── step 7: fit the time budget ──
    limit = (time_budget_min or 0) * 60
    if limit:
        def total():
            return sum(_est_seconds(i) for i in items)
        # first trim isolation/core sets down to 2, last exercise first
        for it in reversed(items):
            while total() > limit and it["tier"] >= 3 and it["sets"] > 2:
                it["sets"] -= 1
        # then drop whole isolation/core exercises from the end (never anchors)
        while total() > limit:
            idx = next((i for i in range(len(items) - 1, -1, -1) if items[i]["tier"] >= 3), None)
            if idx is None:
                break
            items.pop(idx)

    for i, it in enumerate(items, 1):
        it["order"] = i

    est = round(sum(_est_seconds(i) for i in items) / 60)
    return {"exercises": items, "est_minutes": est}
