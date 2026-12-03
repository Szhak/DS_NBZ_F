# Verification run

These archived measurements were collected against the same CityParcel runtime in an earlier verification run. CI in this repository produces new artifacts for the checked-out revision.

| Evidence | Reproduction |
| --- | --- |
| [Test summary and coverage](tests.txt) | `docker compose run --build --rm tests` |
| [Clean startup and API restart](api-recovery.json) | `python scripts/api_recovery.py` |
| [Replica and standby faults](recovery.json) | `python scripts/resilience.py` |
| [Paced benchmark](benchmark.json) | `python scripts/benchmark.py --count 120 --rate 20 --workers 8` |
| [Runtime versions](environment.txt) | Docker, PostgreSQL, Nginx and Python |
