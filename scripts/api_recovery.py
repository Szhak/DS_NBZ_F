"""Start a fresh CityParcel stack and verify gateway recovery after stopping api1."""

import json
import os
import socket
import subprocess
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen
from uuid import uuid4


def free_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def wait_for_replicas(port, replicas, timeout):
    start = time.perf_counter()
    pending = set(replicas)
    while (remaining := timeout - (time.perf_counter() - start)) > 0:
        try:
            with urlopen(f"http://127.0.0.1:{port}/health", timeout=min(1, remaining)) as reply:
                health = json.load(reply)
            if health.get("status") == "ready":
                pending.discard(health.get("replica"))
            if not pending and (elapsed := time.perf_counter() - start) <= timeout:
                return elapsed
        except (URLError, TimeoutError):
            pass
        time.sleep(0.1)
    raise RuntimeError(f"Replicas not ready through the gateway after {timeout}s: {sorted(pending)}")


def main():
    root = Path(__file__).resolve().parents[1]
    project = "parcel_recovery_" + uuid4().hex[:12]
    port = free_port()
    env = {**os.environ, "CITYPARCEL_PORT": str(port)}

    def compose(*arguments):
        subprocess.run(
            ["docker", "compose", "-f", str(root / "docker-compose.yml"), "-p", project, *arguments],
            cwd=root,
            env=env,
            check=True,
        )

    try:
        start = time.perf_counter()
        compose("up", "-d", "--wait", "--wait-timeout", "180")
        wait_for_replicas(port, {"api1", "api2"}, timeout=10)
        startup_elapsed = time.perf_counter() - start
        if startup_elapsed > 180:
            raise RuntimeError("Fresh stack took longer than 180 seconds to become ready")

        compose("stop", "api1")
        recovery_elapsed = wait_for_replicas(port, {"api2"}, timeout=5)
        compose("restart", "--no-deps", "api1")
        wait_for_replicas(port, {"api1", "api2"}, timeout=20)

        print(json.dumps({
            "startup_seconds": round(startup_elapsed, 3),
            "api_survivor_s_after_stop": round(recovery_elapsed, 3),
            "api_replicas_after_restart": ["api1", "api2"],
        }, indent=2))
    finally:
        compose("down", "--volumes")


if __name__ == "__main__":
    main()
