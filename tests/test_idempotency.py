import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Lock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.db import connect
from app.idempotency import once


@pytest.mark.skipif(not os.environ.get('DATABASE_URL'), reason='PostgreSQL is required')
def test_concurrent_replay_writes_once_and_rejects_a_changed_payload():
    key = uuid4().hex
    barrier = Barrier(2)
    lock = Lock()
    invocations = []

    def perform():
        with lock:
            invocations.append(1)
        return {'id': str(uuid4())}

    def execute(value):
        with connect(write=True) as db:
            return once(db, 'test', 'concurrent-replay', key, {'value': value}, perform)

    def attempt():
        barrier.wait(timeout=5)
        return execute('original')

    with ThreadPoolExecutor(max_workers=2) as executor:
        first = executor.submit(attempt)
        second = executor.submit(attempt)
        assert first.result(timeout=10) == second.result(timeout=10)

    assert invocations == [1]
    with pytest.raises(HTTPException) as error:
        execute('changed')
    assert error.value.status_code == 409
