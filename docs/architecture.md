# Architecture

## Data model (ERD)

```mermaid
erDiagram
  users ||--o| courier_profiles : has
  users ||--o{ deliveries : sends
  courier_profiles o|--o{ deliveries : handles
  deliveries ||--|{ delivery_addresses : locates
  deliveries ||--|{ delivery_events : records
  users ||--o{ delivery_events : performs
  users { uuid id PK string email UK string role }
  courier_profiles { uuid user_id PK,FK string display_name }
  deliveries { uuid id PK uuid sender_id FK uuid courier_id FK string status }
  delivery_addresses { uuid delivery_id PK,FK string kind PK string address }
  delivery_events { bigint id PK uuid delivery_id FK uuid actor_id FK string status }
  idempotency_keys { string scope PK string operation PK string key PK string request_hash jsonb result }
```

Account information belongs to the user, courier-only data to the profile. The address depends on the entire delivery/kind key. One event records one state transition and its actor. The current state is the transactionally maintained snapshot for the dispatch queue. A unique event constraint also forbids a repeated visit to a state in this lifecycle. Replay scope can identify an authenticated user or a public registration email, so it has no user foreign key. The partial queue index covers open deliveries. The sender index supports listing a sender's orders.
