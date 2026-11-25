"""Apply generator labels from data/exercise_labels.csv.

Runs on every startup. The CSV is the source of truth:
- every exercise's labels are cleared, then the CSV rows are labelled
- only labelled exercises (tier not null) are used by the generator
- rows with source "new" are created if they don't exist yet
"""
import csv
from pathlib import Path

from sqlalchemy import select, update

from db import SessionLocal
from models import Exercise

LABELS_FILE = Path(__file__).parent / "data" / "exercise_labels.csv"

# Exercises that aren't in either dataset, added by hand.
NEW_EXERCISES = {
    "Bayesian Cable Curl": dict(
        difficulty="intermediate", category="machine", secondary=["forearm"],
        equipment="cable", mechanic="isolation", force="pull",
        instructions=[
            "Set a cable to the lowest position with a single handle and face away from the stack.",
            "Step forward so your working arm is pulled slightly behind your body.",
            "Curl the handle up while keeping your elbow back, then lower slowly to a full stretch.",
        ],
    ),
    "Low-to-High Cable Fly": dict(
        difficulty="beginner", category="machine", secondary=["front-deltoids"],
        equipment="cable", mechanic="isolation", force="push",
        instructions=[
            "Set both cables to the lowest position and stand in the middle with a handle in each hand.",
            "With a slight bend in the elbows, sweep your hands up and together to about chin height.",
            "Squeeze your upper chest, then lower slowly back to the start.",
        ],
    ),
    "Machine Lateral Raise": dict(
        difficulty="beginner", category="machine", secondary=[],
        equipment="machine", mechanic="isolation", force="push",
        instructions=[
            "Sit in the machine with the pads against the outside of your upper arms.",
            "Raise your arms out to the sides until they are about parallel with the floor.",
            "Pause briefly, then lower under control.",
        ],
    ),
}


def apply_labels():
    if not LABELS_FILE.exists():
        print(f"[labels] {LABELS_FILE} not found, skipping")
        return

    rows = list(csv.DictReader(LABELS_FILE.open(encoding="utf-8")))

    with SessionLocal() as db:
        # 1. create hand-added exercises if missing
        for r in rows:
            if r["source"] != "new":
                continue
            exists = db.scalar(select(Exercise.id).where(Exercise.name == r["name"]))
            if exists is None:
                db.add(Exercise(name=r["name"], target=r["target"], source="myodex",
                                **NEW_EXERCISES[r["name"]]))
        db.flush()

        # 2. clear all labels, so anything removed from the CSV drops out of the generator
        db.execute(update(Exercise).values(pattern=None, tier=None, fatigue=None, stretch_bias=None))

        # 3. label each row (name + target, since some names appear under two muscles)
        missing = []
        for r in rows:
            e = db.scalars(
                select(Exercise)
                .where(Exercise.name == r["name"], Exercise.target == r["target"])
                .order_by(Exercise.id)
                .limit(1)
            ).first()
            if e is None:
                missing.append(r["name"])
                continue
            e.pattern = r["pattern"]
            e.tier = int(r["tier"])
            e.fatigue = int(r["fatigue"])
            e.stretch_bias = r["stretch_bias"].strip().lower() == "true"

        db.commit()
        print(f"[labels] labelled {len(rows) - len(missing)} exercises", flush=True)
        if missing:
            print(f"[labels] not found: {missing}", flush=True)