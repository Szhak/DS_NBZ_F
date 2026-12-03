from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import httpx
import pytest

from tests.conftest import create, key

REPLICAS = ["http://api1:8000", "http://api2:8000"]


def race(path_headers, payload=None):
    start = Barrier(2)

    def send(i):
        path, headers = path_headers[i]
        start.wait(timeout=10)
        return httpx.post(REPLICAS[i] + path, headers=headers, json=payload, timeout=12)

    with ThreadPoolExecutor(max_workers=2) as executor:
        return list(executor.map(send, range(2)))


@pytest.mark.parametrize("other_action", ["claim", "cancel"])
def test_exclusive_changes(client, sender, couriers, other_action):
    path = create(client, sender)
    other = couriers[1] if other_action == "claim" else sender
    replies = race(
        [
            (path + "/claim", {**couriers[0], **key()}),
            (path + "/" + other_action, {**other, **key()}),
        ]
    )
    assert sorted(r.status_code for r in replies) == [200, 409]
    winner_index, winner = next(
        (index, reply.json()) for index, reply in enumerate(replies)
        if reply.status_code == 200
    )
    actor = client.get("/accounts/me", headers=(couriers[0], other)[winner_index])
    assert actor.status_code == 200, actor.text
    actor_id = actor.json()["id"]
    cancelled = winner_index == 1 and other_action == "cancel"
    expected_status = "CANCELLED" if cancelled else "ASSIGNED"
    expected_courier = None if cancelled else actor_id
    assert winner["status"] == expected_status
    assert winner["courier_id"] == expected_courier

    history = client.get(path + "/history", headers=sender)
    assert history.status_code == 200, history.text
    events = history.json()
    assert [event["status"] for event in events] == ["CREATED", expected_status]
    assert events[-1]["actor_id"] == actor_id

    current = client.get(path, headers=sender)
    assert current.status_code == 200, current.text
    assert current.json()["status"] == expected_status
    assert current.json()["courier_id"] == expected_courier


def test_concurrent_create(client, sender):
    headers = {**sender, **key()}
    replies = race(
        [("/deliveries", headers)] * 2, {"pickup": "Oak Lane", "dropoff": "Pine Lane"}
    )
    assert [r.status_code for r in replies] == [201, 201]
    assert replies[0].json() == replies[1].json()
    assert len(client.get("/deliveries", headers=sender).json()) == 1
