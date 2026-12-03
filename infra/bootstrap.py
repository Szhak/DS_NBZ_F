import os
import secrets
from pathlib import Path

from alembic import command
from alembic.config import Config

from app.seed import seed


def main():
    key = Path(os.environ["APP_SECRET_FILE"])
    if not key.exists():
        staging = key.with_suffix(".tmp")
        staging.write_text(secrets.token_hex(48))
        staging.chmod(0o400)
        staging.replace(key)
    command.upgrade(Config("alembic.ini"), "head")
    seed()


if __name__ == "__main__":
    main()
