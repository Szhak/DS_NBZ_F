import os
import logging
from contextlib import closing, contextmanager
from threading import Event, Timer

import psycopg
from psycopg.rows import dict_row


logger = logging.getLogger(__name__)
COMMIT_TIMEOUT_SECONDS = 3


class UnconfirmedWrite(psycopg.OperationalError):
    """PostgreSQL did not confirm the transaction's replicated commit."""


def commit_write(db):
    expired = Event()
    warned = False

    def notice(message):
        nonlocal warned
        if message.severity_nonlocalized == "WARNING":
            warned = True

    def cancel():
        expired.set()
        try:
            db.cancel_safe(timeout=1)
        except psycopg.Error as exc:
            logger.warning("Database request cancellation failed: %s", exc)

    # PostgreSQL 16 stops statement_timeout before waiting for sync commit.
    # A canceled replication wait can yield a warning after a local commit.
    db.add_notice_handler(notice)
    deadline = Timer(COMMIT_TIMEOUT_SECONDS, cancel)
    deadline.daemon = True
    deadline.start()
    try:
        db.commit()
    finally:
        deadline.cancel()
        deadline.join()
        db.remove_notice_handler(notice)
    if expired.is_set() or warned:
        raise UnconfirmedWrite("Replication did not confirm the write")


@contextmanager
def connect(*, write=False):
    with closing(psycopg.connect(
        os.environ["DATABASE_URL"], row_factory=dict_row, connect_timeout=5
    )) as db:
        if write:
            db.execute("SET LOCAL statement_timeout = '3s'")
        yield db
        if write:
            commit_write(db)
        else:
            db.commit()
