# CityParcel

CityParcel is a distributed parcel dispatch API. Senders create and track deliveries. Couriers claim an available order and record pickup and completion. PostgreSQL serializes competing writes and keeps the original response available for retries.

## Team roles and responsibilities

CityParcel assigns implementation and review to three GitHub accounts. The table records the planned module ownership and review assignments.

| GitHub account | Responsibilities | Review role for these changes |
| --- | --- | --- |
| [Szhak](https://github.com/Szhak) | Project foundation, accounts and access control, Docker and Nginx, CI, and the release guide | `nazikeimurat-hash` |
| [baknassip2](https://github.com/baknassip2) | PostgreSQL schema, migrations and seed data, idempotency, sender orders, and storage resilience | `Szhak` |
| [nazikeimurat-hash](https://github.com/nazikeimurat-hash) | Delivery lifecycle, courier dispatch and tracking, concurrency tests, performance benchmark, and defense materials | `baknassip2` |

### Web interface contributors

| GitHub account | Contributions |
| --- | --- |
| [baha2365](https://github.com/baha2365) | Initial static web interface and live distributed-system demos |
| [baknassip2](https://github.com/baknassip2) | Browser request retries and session handling |
| [nazikeimurat-hash](https://github.com/nazikeimurat-hash) | Workspace prototype, recovery controls, and HTML/CSS accessibility |
| [Szhak](https://github.com/Szhak) | Nginx and Compose integration, browser checks, CI, and release instructions |

## Run from a clean clone

Install Docker with Compose v2 or later and start the Docker engine. Clone the repository and start the stack.

```sh
git clone https://github.com/Szhak/DS_NBZ_F.git
cd DS_NBZ_F
docker compose up
```

Open the [web app](http://127.0.0.1:18087/ui/), [Swagger UI](http://127.0.0.1:18087/docs), or [health endpoint](http://127.0.0.1:18087/health). Compose initializes PostgreSQL and its synchronous standby, then runs migrations and seeds the demo accounts before starting the two API instances. Nginx serves the static web app and forwards API requests to both replicas. Named volumes persist the databases and signing key across restarts. Use `docker compose down` to stop the stack and keep its volumes.

## Use the web interface

Open the web app after `docker compose up`. The interface is served from `frontend/` on the same origin as the API. Pick a demo account on the sign-in page, or register a sender account.

| Role | What the interface offers |
| --- | --- |
| Sender | Create a delivery, list and filter your deliveries, open the progress and history, and cancel while no courier has claimed it |
| Courier | See the queue of unclaimed orders, claim one, mark it picked up, then delivered |
| Administrator | Create courier accounts and open any delivery by its ID |

The **Distributed demo** tab sends live requests to check load balancing, replay with the same `Idempotency-Key`, and the result of two couriers competing for one delivery. When the web app cannot confirm a delivery write, use its **Retry** control to send the same key and payload. Pending delivery writes stay in the current tab through reloads. If an uncertain claim already removed the order from the queue, use its pending retry control to recover the assignment.

The API does not list a courier's claimed orders, so each browser remembers them under **My jobs**.

For a live three-session walkthrough, use separate profiles for the sender and the two couriers. Create an order as the sender and open the courier queue in both other profiles. If both try to claim the same order, only one succeeds. The assigned courier can then record pickup and completion. Refresh the sender's delivery history to see the four events.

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

To connect pgAdmin from the host, opt in to the loopback PostgreSQL ports. This configuration uses `127.0.0.1:5433` for the primary and `127.0.0.1:5434` for the read-only standby by default. Set `CITYPARCEL_DB_PORT` or `CITYPARCEL_STANDBY_DB_PORT` if a port is already in use.

```sh
docker compose -f docker-compose.yml -f docker-compose.pgadmin.yml up
```

## Verify

```sh
docker compose run --build --rm tests
python scripts/api_recovery.py
python scripts/resilience.py
python scripts/benchmark.py --count 120 --rate 20 --workers 8
```

`api_recovery.py` creates its own temporary Compose project. The other scripts use the running demo stack and the selected `COMPOSE_PROJECT_NAME` and `CITYPARCEL_PORT`. The resilience drill temporarily stops `api1` and the standby, restores each in a `finally` block, and checks the outcome. The load test writes sample orders. Coverage measures the application code reached in the test process. Separate network tests exercise the running replicas.

Run the browser suite against a running demo stack with fresh volumes. Install Node.js 22 for these checks. On Linux, install Chromium system dependencies with `npx playwright install --with-deps chromium` instead of the browser-only install below.

```sh
cd tests/browser
npm ci
npx playwright install chromium
npm test
```

The browser suite uses three independent sessions to register a sender, race two couriers, and track a delivery. It drops responses after confirmed writes to check that a reload and retry preserve the request and create only one order or assignment. It also checks that an old history response cannot display delivery data after switching accounts. The same suite runs in GitHub Actions.

## Project evidence

- [Requirements and capacity estimates](docs/requirements.md)
- [Architecture, ERD, sequence diagram and CAP/PACELC](docs/architecture.md)
- [OpenAPI contract](docs/openapi.json)
- [Browser workflows](docs/ui-flow.md) and [interface prototype](frontend/prototype/index.html)
- [Verification and performance results](docs/evidence)
- [Timed defense walkthrough](docs/demo.md) and [eight slides](docs/CityParcel.pdf)
- [Branch and review workflow](docs/review.md)
