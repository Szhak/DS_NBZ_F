# CityParcel

CityParcel is a distributed parcel dispatch API. Senders create and track deliveries. Couriers claim an available order and record pickup and completion. PostgreSQL serializes competing writes and keeps the original response available for retries.

## Team roles and responsibilities

CityParcel assigns implementation and review to three GitHub accounts. The table records the planned module ownership and review assignments.

| GitHub account | Responsibilities | Review role for these changes |
| --- | --- | --- |
| [Szhak](https://github.com/Szhak) | Project foundation, accounts and access control, Docker and Nginx, CI, and the release guide | `nazikeimurat-hash` |
| [baknassip2](https://github.com/baknassip2) | PostgreSQL schema, migrations and seed data, idempotency, sender orders, and storage resilience | `Szhak` |
| [nazikeimurat-hash](https://github.com/nazikeimurat-hash) | Delivery lifecycle, courier dispatch and tracking, concurrency tests, performance benchmark, and defense materials | `baknassip2` |

## Run from a clean clone

Install Docker with Compose v2 or later and start the Docker engine. Clone the repository and start the stack.

```sh
git clone https://github.com/Szhak/DS_NBZ_F.git
cd DS_NBZ_F
docker compose up
```

Open [Swagger UI](http://127.0.0.1:18087/docs) or [health](http://127.0.0.1:18087/health). Compose initializes PostgreSQL and its synchronous standby, then runs migrations and seeds the demo accounts before starting the two API instances. Nginx serves the API on loopback. Named volumes persist the databases and signing key across restarts. Use `docker compose down` to stop the stack and keep its volumes.

## Use the web interface

Open [http://127.0.0.1:18087/](http://127.0.0.1:18087/) after `docker compose up`. The Nginx gateway serves the interface from `frontend/` on the same origin as the API, so every click goes through the load balancer to `api1` or `api2`. Pick a demo account on the sign-in page, or create a sender account.

| Role | What the interface offers |
| --- | --- |
| Sender | Create a delivery, list and filter your deliveries, open the progress and history, and cancel while no courier has claimed it |
| Courier | See the queue of unclaimed orders, claim one, mark it picked up, then delivered |
| Administrator | Create courier accounts and open any delivery by its ID |

The **Distributed demo** tab runs three live checks. It shows how Nginx spreads requests across both replicas, that a retry with the same `Idempotency-Key` returns the same delivery, and that two couriers claiming one order at once produce one success and one HTTP 409. Every write button keeps its idempotency key until the request succeeds, so pressing it again after a `503` replays the request safely.

The API does not list a courier's claimed orders, so each browser remembers them under **My jobs**.

## Try a delivery

With Python 3 on the host, run `python scripts/demo.py` in a second terminal. It signs in, creates a delivery twice with one key, claims it, records pickup and delivery, then prints the history.

To work in Swagger, call `POST /auth/login` with a demo email and the password `CityParcel-demo1`. Paste the access token into **Authorize**. Use a fresh `Idempotency-Key` for each intended write and retain the key and payload for retries.

| Role | Demo email |
| --- | --- |
| Sender | `sender@cityparcel.example` |
| Courier | `courier1@cityparcel.example` or `courier2@cityparcel.example` |
| Administrator | `admin@cityparcel.example` |

The API returns `401` for missing or invalid credentials, `403` for insufficient permissions, `404` for a missing or inaccessible delivery, `409` for conflicting state or a key reused with a different payload within its scope, and `422` for invalid input. A `503` on a write can mean its commit is awaiting replication confirmation. Retry with the same key and payload once storage is available.

Set `CITYPARCEL_PORT` to change the host port. This configuration uses demo credentials for local reproduction. For an external deployment, provision credentials privately, supply high-entropy URL-safe `DB_PASSWORD`, `APP_DB_PASSWORD` and `REPL_PASSWORD`, configure TLS, and initialize with `DEMO_DATA=0` and fresh volumes. Provision the first administrator separately when demo seeding is disabled.

## Verify

```sh
docker compose run --build --rm tests
python scripts/api_recovery.py
python scripts/resilience.py
python scripts/benchmark.py --count 120 --rate 20 --workers 8
```

`api_recovery.py` creates its own temporary Compose project. The other scripts use the running demo stack and the selected `COMPOSE_PROJECT_NAME` and `CITYPARCEL_PORT`. The resilience drill temporarily stops `api1` and the standby, restores each in a `finally` block, and checks the outcome. The load test writes sample orders. Coverage measures the application code reached in the test process. Separate network tests exercise the running replicas.

## Project evidence

- [Requirements and capacity estimates](docs/requirements.md)
- [Architecture, ERD, sequence diagram and CAP/PACELC](docs/architecture.md)
- [OpenAPI contract](docs/openapi.json)
- [Verification and performance results](docs/evidence)
- [Timed defense walkthrough](docs/demo.md) and [eight slides](docs/CityParcel.pdf)
- [Branch and review workflow](docs/review.md)
