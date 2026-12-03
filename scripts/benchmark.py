"""Measure successful courier claims at a paced arrival rate, through Nginx."""

import argparse
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from client import create, login, request


def benchmark(count, rate, workers):
    sender, courier = login("sender"), login("courier1")
    ids = [create(sender)["id"] for _ in range(count)]

    def claim(order_id, due):
        request("/deliveries/" + order_id + "/claim", courier, {}, uuid4().hex)
        return (time.perf_counter() - due) * 1000

    with ThreadPoolExecutor(max_workers=workers) as pool:
        start = time.perf_counter()
        jobs = []
        for i, order_id in enumerate(ids):
            due = start + i / rate
            time.sleep(max(0, due - time.perf_counter()))
            jobs.append(pool.submit(claim, order_id, due))
        times = sorted(job.result() for job in jobs)
        elapsed = time.perf_counter() - start
    return {
        "operation": "claim",
        "samples": count,
        "target_rps": rate,
        "workers": workers,
        "errors": 0,
        "elapsed_s": round(elapsed, 3),
        "throughput_rps": round(count / elapsed, 2),
        "p50_ms": round(times[math.ceil(count * 0.50) - 1], 2),
        "p95_ms": times[math.ceil(count * 0.95) - 1],
        "p99_ms": round(times[math.ceil(count * 0.99) - 1], 2),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--count", type=int, default=120)
    p.add_argument("--rate", type=int, default=20)
    p.add_argument("--workers", type=int, default=8)
    p.add_argument("--max-p95-ms", type=float, default=500,
                   help="Fail when the measured p95 reaches this limit (default: 500 ms).")
    args = p.parse_args()
    if min(args.count, args.rate, args.workers, args.max_p95_ms) <= 0 or not math.isfinite(args.max_p95_ms):
        p.error("use positive values")
    result = benchmark(args.count, args.rate, args.workers)
    print(json.dumps(result, indent=2))
    if result["p95_ms"] >= args.max_p95_ms:
        raise SystemExit(f"Dispatch p95 must be below {args.max_p95_ms:g} ms")
