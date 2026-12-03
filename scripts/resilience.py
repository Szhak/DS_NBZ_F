"""Run against the demo Compose project. Restore each stopped service in finally."""

import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError, URLError
from uuid import uuid4

from client import login, request


def compose(*args):
    return subprocess.run(
        ["docker", "compose", *args], check=True, capture_output=True, text=True
    ).stdout.strip()


def wait_for(check, timeout=40):
    start = time.monotonic()
    while time.monotonic() - start < timeout:
        try:
            if check():
                elapsed = time.monotonic() - start
                if elapsed <= timeout:
                    return round(elapsed, 3)
                break
        except (URLError, TimeoutError):
            pass
        time.sleep(0.1)
    raise RuntimeError(f"Condition was not met within {timeout} seconds")


def primary(query):
    return compose(
        "exec", "-T", "primary", "psql", "-U", "postgres", "-d", "cityparcel", "-Atc", query
    )


def waiting_for_standby():
    waiting = primary(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE usename='parcel_api' AND wait_event='SyncRep'"
    )
    return int(waiting) > 0


def expect_unconfirmed(sender, body, key):
    try:
        request("/deliveries", sender, body, key, timeout=7)
    except HTTPError as error:
        if error.code == 503:
            return error.code
        raise
    raise AssertionError("Write received acknowledgment without standby")


def main():
    sender = login("sender")
    result = {}
    body = {"pickup": "Station Road", "dropoff": "Airport Road"}
    try:
        compose("stop", "api1")
        result["api_survivor_s_after_stop"] = wait_for(
            lambda: request("/health", timeout=1)["replica"] == "api2", timeout=5
        )
        result["write_via_survivor"] = request(
            "/deliveries", sender, body, uuid4().hex
        )["status"]
    finally:
        compose("start", "api1")

    key = uuid4().hex
    try:
        compose("stop", "standby")
        with ThreadPoolExecutor(max_workers=1) as executor:
            original = executor.submit(expect_unconfirmed, sender, body, key)
            wait_for(waiting_for_standby, timeout=3)
            result["sync_rep_observed"] = True
            result["write_http_status_without_standby"] = original.result()
        local_id = primary(
            "SELECT result->>'id' FROM idempotency_keys "
            f"WHERE operation='create-delivery' AND key='{key}'"
        )
        assert local_id, "The fault test must exercise a locally committed response"
        result["replay_http_status_without_standby"] = expect_unconfirmed(sender, body, key)
    finally:
        compose("start", "standby")

    wait_for(
        lambda: primary("SELECT count(*) FROM pg_stat_replication WHERE sync_state='sync'") == "1"
    )
    reply = request("/deliveries", sender, body, key)
    assert reply["id"] == local_id
    assert request("/deliveries", sender, body, key)["id"] == local_id
    events = request("/deliveries/" + local_id + "/history", sender)
    assert [e["status"] for e in events] == ["CREATED"]
    result["events_after_replay"] = len(events)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
