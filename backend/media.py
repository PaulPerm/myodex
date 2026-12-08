"""Give the original exercises how-to steps and photos.

Runs on every startup. data/exercise_media.csv maps each original exercise
(name + target) to its twin in free-exercise-db; the twin's instructions and
photos are copied over. Originals with no good twin get hand-written steps
below (no photos). Names, ids and workout history are untouched.
"""
import csv
import json
from pathlib import Path

from sqlalchemy import select

from db import SessionLocal
from models import Exercise

DATA = Path(__file__).parent / "data"
MAP_FILE = DATA / "exercise_media.csv"
DB_FILE = DATA / "free-exercise-db.json"
IMAGE_BASE = "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/"

# (name, target) -> steps, for originals the dataset doesn't have
MANUAL = {
    ("Pike Push Up", "front-deltoids"): [
        "Start in a push-up position, then walk your feet in and lift your hips so your body makes an upside-down V.",
        "Keep your arms straight and your head between your arms.",
        "Bend your elbows to lower the top of your head toward the floor, just in front of your hands.",
        "Press back up to straight arms. Elevate your feet on a bench to make it harder.",
    ],
    ("Dead Hang", "forearm"): [
        "Grab a pull-up bar with an overhand grip, hands about shoulder-width apart.",
        "Lift your feet and hang with straight arms, shoulders relaxed and body still.",
        "Breathe steadily and hold for time. Step down before your grip gives out completely.",
    ],
    ("Bird Dog", "lower-back"): [
        "Start on hands and knees, hands under shoulders and knees under hips, back flat.",
        "Brace your core and reach one arm forward while extending the opposite leg back.",
        "Hold for a second without letting your hips tilt or your back sag.",
        "Return to the start and switch sides.",
    ],
    ("Dragon Flag", "abs"): [
        "Lie on a bench and grip it behind your head.",
        "Lift your hips and legs until your body is straight, resting on your upper back and shoulders.",
        "Keeping your body rigid from shoulders to toes, lower your legs slowly toward the bench.",
        "Stop just before your hips touch, then raise back up. Bend your knees to make it easier.",
    ],
    ("Side Plank", "obliques"): [
        "Lie on your side with your elbow directly under your shoulder and your legs stacked.",
        "Lift your hips so your body forms a straight line from head to feet.",
        "Keep your hips high and your core tight, and hold for time.",
        "Lower with control and switch sides.",
    ],
    ("Smith Machine Hip Thrust", "gluteal"): [
        "Sit on the floor with your upper back against a bench and the Smith bar over your hips (use a pad).",
        "Plant your feet about hip-width apart, knees bent.",
        "Drive through your heels to lift your hips until your thighs are level with your body, squeezing your glutes.",
        "Pause at the top, then lower under control.",
    ],
    ("Copenhagen Plank", "adductor"): [
        "Lie on your side next to a bench and place your top leg on it, the bench under your knee or ankle.",
        "Set your elbow under your shoulder.",
        "Lift your hips so your body is straight, holding yourself up with the top leg pressing into the bench.",
        "Hold for time, then switch sides. Supporting at the knee is easier than at the ankle.",
    ],
    ("Lateral Lunge", "adductor"): [
        "Stand with your feet together, holding a weight at your chest if you like.",
        "Take a big step out to the side and sit your hips back, bending that knee while the other leg stays straight.",
        "Keep your chest up and your heel down.",
        "Push off the bent leg to return to the start, then repeat on the other side.",
    ],
    ("Cable Hip Abduction", "abductors"): [
        "Attach an ankle strap to a low cable and fasten it to the ankle farthest from the machine.",
        "Stand side-on to the stack, holding the frame for balance.",
        "Keeping your leg straight, lift it out to the side away from the machine.",
        "Pause, then return slowly without letting the weight stack touch down.",
    ],
    ("Clamshell", "abductors"): [
        "Lie on your side with your hips and knees bent and your feet together. A band above the knees makes it harder.",
        "Keeping your feet touching, lift your top knee as high as you can without rolling your hips back.",
        "Pause at the top, then lower slowly.",
        "Finish the set, then switch sides.",
    ],
}


def apply_media():
    if not MAP_FILE.exists() or not DB_FILE.exists():
        print("[media] data files missing, skipping")
        return

    source = {e["id"]: e for e in json.loads(DB_FILE.read_text(encoding="utf-8"))}
    plan = {}
    for r in csv.DictReader(MAP_FILE.open(encoding="utf-8")):
        e = source.get(r["source_id"])
        if e:
            plan[(r["name"], r["target"])] = (
                e.get("instructions") or [],
                [IMAGE_BASE + p for p in e.get("images") or []],
            )
    for key, steps in MANUAL.items():
        plan.setdefault(key, (steps, []))

    updated = 0
    with SessionLocal() as db:
        rows = db.scalars(select(Exercise).where(Exercise.source == "myodex"))
        for ex in rows:
            media = plan.get((ex.name, ex.target))
            if not media:
                continue
            steps, images = media
            if list(ex.instructions or []) != steps or list(ex.images or []) != images:
                ex.instructions = steps
                ex.images = images
                updated += 1
        db.commit()
    print(f"[media] updated {updated} exercises", flush=True)
