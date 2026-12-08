from alembic import command
from alembic.config import Config
from seed import seed_if_empty
from import_exercises import import_free_exercise_db
from labels import apply_labels
from media import apply_media

def pytest_sessionstart(session):
    """Runs before pytest collects any tests: create tables, seed, import, label."""
    command.upgrade(Config("alembic.ini"), "head")
    seed_if_empty()
    import_free_exercise_db()
    apply_labels()
    apply_media()