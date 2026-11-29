"""Unit tests for generator.py. No database needed."""
import random

from generator import generate


def ex(id, name, target, pattern, tier, fatigue=1, secondary=(), category="free_weight",
       stretch=False, difficulty="intermediate"):
    return dict(id=id, name=name, target=target, secondary=list(secondary), category=category,
                difficulty=difficulty, pattern=pattern, tier=tier, fatigue=fatigue,
                stretch_bias=stretch)


POOL = [
    ex(1, "Barbell Squat", "quadriceps", "squat", 1, 3, ["gluteal", "hamstring"]),
    ex(2, "Deadlift", "lower-back", "hinge", 1, 3, ["hamstring", "gluteal"]),
    ex(3, "Romanian Deadlift", "hamstring", "hinge", 2, 2, ["gluteal"], stretch=True),
    ex(4, "Leg Press", "quadriceps", "squat", 2, 2, ["gluteal"], category="machine"),
    ex(5, "Leg Extension", "quadriceps", "isolation_quadriceps", 3, category="machine"),
    ex(6, "Seated Leg Curl", "hamstring", "isolation_hamstring", 3, category="machine", stretch=True),
    ex(7, "Standing Calf Raise", "calves", "isolation_calves", 3, stretch=True),
    ex(8, "Cable Crunch", "abs", "core", 4, category="machine"),
    ex(9, "Barbell Bench Press", "chest", "horizontal_push", 1, 2, ["triceps", "front-deltoids"]),
    ex(10, "Incline Dumbbell Press", "chest", "horizontal_push", 2, 2, ["front-deltoids", "triceps"]),
    ex(11, "Cable Crossover", "chest", "isolation_chest", 3, category="machine", stretch=True),
    ex(12, "Overhead Press", "front-deltoids", "vertical_push", 1, 2, ["triceps"]),
    ex(13, "Side Lateral Raise", "front-deltoids", "isolation_front-deltoids", 3),
    ex(14, "Tricep Pushdown", "triceps", "isolation_triceps", 3, category="machine"),
    ex(15, "Overhead Tricep Extension", "triceps", "isolation_triceps", 3, stretch=True),
    ex(16, "Lunges", "quadriceps", "lunge", 2, 2, ["gluteal", "hamstring"]),
    ex(17, "Unlabelled Oddity", "quadriceps", None, None),
]


def run(**kw):
    kw.setdefault("rng", random.Random(0))
    return generate(POOL, **kw)["exercises"]


def names(items):
    return [e["name"] for e in items]


def test_compound_before_isolation():
    order = names(run(muscles=["quadriceps"]))
    assert order.index("Barbell Squat") < order.index("Leg Extension")


def test_tiers_never_go_backwards():
    for goal in ("strength", "hypertrophy", "endurance"):
        tiers = [e["tier"] for e in run(muscles=["quadriceps", "hamstring", "chest", "abs"], goal=goal)]
        assert tiers == sorted(tiers), goal


def test_core_always_last():
    items = run(muscles=["abs", "quadriceps", "chest"])
    assert items[-1]["tier"] == 4


def test_only_one_heavy_axial_lift():
    items = run(muscles=["quadriceps", "lower-back", "hamstring"], goal="strength")
    assert sum(1 for e in items if e["fatigue"] == 3) == 1


def test_unlabelled_exercises_ignored():
    assert "Unlabelled Oddity" not in names(run(muscles=["quadriceps"]))


def test_no_duplicates():
    order = names(run(muscles=["quadriceps", "hamstring", "chest", "triceps"]))
    assert len(order) == len(set(order))


def test_equipment_filter():
    items = run(muscles=["chest", "quadriceps"], categories=["machine"])
    assert items and all(e["category"] == "machine" for e in items)


def test_prescription_by_goal():
    strength = run(muscles=["quadriceps"], goal="strength")[0]
    endurance = run(muscles=["quadriceps"], goal="endurance")[0]
    assert strength["reps"] == "3-5" and strength["rest_sec"] >= 180
    assert endurance["rest_sec"] <= 90


def test_warmup_only_on_tier1():
    for e in run(muscles=["quadriceps", "chest"]):
        assert bool(e["warmup"]) == (e["tier"] == 1)


def test_shoulders_get_lateral_raise():
    assert "Side Lateral Raise" in names(run(muscles=["front-deltoids"], goal="hypertrophy"))


def test_time_budget_keeps_anchors():
    muscles = ["quadriceps", "hamstring", "chest", "triceps"]
    full = run(muscles=muscles, time_budget_min=0)
    short = run(muscles=muscles, time_budget_min=20)
    anchors = {e["name"] for e in full if e["tier"] <= 2}
    assert anchors <= set(names(short))
    assert len(short) < len(full)


def test_priority_muscle_first_in_its_tier():
    items = run(muscles=["chest", "triceps"], priority_muscle="triceps")
    isolations = [e for e in items if e["tier"] == 3]
    assert isolations[0]["target"] == "triceps"


def test_beginner_gets_at_most_one_tier1():
    items = run(muscles=["quadriceps", "chest", "front-deltoids"], experience="beginner")
    assert sum(1 for e in items if e["tier"] == 1) <= 1


def test_order_numbers_are_sequential():
    items = run(muscles=["chest", "quadriceps"])
    assert [e["order"] for e in items] == list(range(1, len(items) + 1))
