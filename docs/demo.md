# Ten-minute defense demonstration

| Time | Demonstration |
| --- | --- |
| 0:00–1:30 | Clone the repository and run `docker compose up`. Explain the architecture while the stack starts. A fresh Compose project name gives a run with empty volumes. |
| 1:30–3:00 | Open Swagger, sign in and explain sender, courier and administrator privileges. Show the available queue and order details. |
| 3:00–4:30 | Run `python scripts/demo.py`. Show the unchanged delivery ID on a same-key retry and the four ordered events. |
| 4:30–6:30 | Run `docker compose run --rm tests`. Explain why a claim competing with another claim or cancellation produces one success and one HTTP 409. |
| 6:30–8:30 | Run `python scripts/resilience.py`. Show the surviving API, the synchronous replication wait, two HTTP 503 responses during the standby outage and one creation event after replay. |
| 8:30–10:00 | Present the measured throughput and p95. Explain why the primary stays the single writer and how replication confirmation changes latency and availability. |

## Oral questions

- Why does `SELECT … FOR UPDATE` ensure a single winner when assignment and cancellation race?
- How can a failed acknowledgment coexist with a locally committed write? How does a replay earn a confirmed response?
- Which keys and indexes enforce uniqueness, queue filtering and stable event order?
- How does Compose wait for migration completion? Which files and volumes preserve state?
- How do tests isolate sender state, the schema bootstrap and deliberately stopped containers?
