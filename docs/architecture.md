# Architecture

## Request path (HLD)

```mermaid
flowchart LR
  C[Sender or courier] --> G[Nginx]
  G --> A[FastAPI 1]
  G --> B[FastAPI 2]
  A --> P[(PostgreSQL primary)]
  B --> P
  P -->|Streaming WAL| S[(Synchronous standby)]
  S -->|Flush acknowledgement| P
  M[Alembic and demo seed] --> P
```

One gateway distributes requests to stateless API containers. Both verify short-lived bearer tokens using the same generated key. API connections use a restricted database role. The migration job waits for standby readiness, takes an advisory transaction lock, upgrades the schema and seeds demo accounts before the API starts.

## Data model (ERD)

```mermaid
erDiagram
  users ||--o| courier_profiles : has
  users ||--o{ deliveries : sends
  courier_profiles o|--o{ deliveries : handles
  deliveries ||--|{ delivery_addresses : locates
  deliveries ||--|{ delivery_events : records
  users ||--o{ delivery_events : performs
  users {
    uuid id PK
    text email UK
    text password_hash
    text role
  }
  courier_profiles {
    uuid user_id PK, FK
    text display_name
  }
  deliveries {
    uuid id PK
    uuid sender_id FK
    uuid courier_id FK
    text status
    timestamptz created_at
  }
  delivery_addresses {
    uuid delivery_id PK, FK
    text kind PK
    text address
  }
  delivery_events {
    bigint id PK
    uuid delivery_id FK
    uuid actor_id FK
    text status
    timestamptz occurred_at
  }
  idempotency_keys {
    text scope PK
    text operation PK
    text key PK
    text request_hash
    jsonb result
  }
```

Account information belongs to the user, courier-only data to the profile. The address depends on the entire delivery/kind key. One event records one state transition and its actor. The current state is the transactionally maintained snapshot for the dispatch queue. A unique event constraint also forbids a repeated visit to a state in this lifecycle. Replay scope can identify an authenticated user or a public registration email, so it has no user foreign key. The partial queue index covers open deliveries. The sender index supports listing a sender's orders.

## Competing claims (LLD)

```mermaid
sequenceDiagram
  participant A as Courier A / API 1
  participant DB as PostgreSQL primary
  participant B as Courier B / API 2
  A->>DB: Reserve scoped replay key, lock delivery
  B->>DB: Reserve distinct key, wait on delivery row
  A->>DB: Assign A, append event, save response, commit
  DB-->>A: Confirm after standby flush
  DB-->>B: Locked row now shows ASSIGNED
  B->>DB: Roll back
  Note over B: Return HTTP 409
```

PostgreSQL READ COMMITTED and a row lock serialize every state transition. Sender cancellation competes for the same row. A transaction inserts its scoped idempotency key before doing business work. A matching retry returns the saved result after a new standby-confirmed WAL write to the ledger. The retry never runs the business operation again. A changed payload receives HTTP 409. A business operation that raises before commit rolls back its key. Retries remain valid while the ledger row and its signing key are available. A deployment that rotates keys needs a fingerprint verification strategy covering the client retry window.

## Failure model and CAP/PACELC

All API reads go to the primary. For acknowledged business writes, this deployment chooses consistency during a partition and accepts replication latency in healthy operation (PACELC PC/EC). A network partition between the primary and its synchronous standby prevents write confirmation. In healthy operation the API pays the additional standby WAL flush round trip. Row locking on the sole writable primary prevents double assignment. Synchronous replication determines acknowledgement and durability. Primary reads can observe a locally committed change whose standby confirmation was interrupted.

A client timeout or HTTP 503 leaves the write result unknown. The API requests cancellation of an outstanding write commit after three seconds. PostgreSQL may have committed locally before cancellation reaches its synchronous replication wait. The replay writes to the same ledger row so its acknowledgement also covers the earlier WAL. Repeat the request with the same key and payload. The fault test observes the SyncRep wait, checks that an initial write and its same-key retry receive HTTP 503 while the standby is stopped, then verifies the recovered delivery has the original ID and one creation event.

The API can serve reads and writes after either API replica stops. The primary and gateway remain single points of service availability. Restarting the primary with its volume restores normal operation when the standby reconnects. Promotion requires operator fencing of the old primary, promotion of the standby, reconfiguration of the write endpoint and re-establishment of a synchronous standby. This Compose deployment models process and network faults on one host. Independent hosts, off-host backups, TLS termination, operator-tested failover and secret rotation belong to deployment operations.
