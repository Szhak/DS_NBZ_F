# Product requirements
CityParcel coordinates a sender and competing couriers in one city. A delivery has one sender, two addresses and at most one assigned courier.

| Actor | Supported actions |
|---|---|
| Sender | Register, sign in, view profile, place an order, filter own orders, read details and tracking history, cancel before assignment |
| Courier | Sign in, browse available deliveries, claim one, record pickup and completion, view assigned order details |
| Administrator | Provision courier accounts and inspect delivery history |

## Acceptance targets

| Metric | Target and procedure |
|---|---|
| Claim latency | p95 below 500 ms at 20 arrivals/s, 120 distinct deliveries, eight client workers |
| Duplicate orders | One stored order after two concurrent identical writes or a retry after a lost response |
| Double assignment | One successful claim and one assignment event for two competing couriers |
| API recovery | A read through the gateway succeeds within five seconds after one API container stops |
| Startup | Healthy stack within 180 s from empty volumes with images available; first-time downloads depend on network speed |
| Replication | Business writes require primary and standby WAL flush before success is returned |

Planning assumptions for a city pilot: 1,000 registered users, 100 active at peak, 1,000 deliveries per day. At one request per five seconds per active user this implies 20 requests/s. At an estimated 4 KiB per delivery including addresses, events, replay records and indexes, allow roughly 1.4 GiB/year per database node before WAL, backups and headroom. Reserve 5 GiB per node for the initial deployment. These are sizing assumptions. The included benchmark exercises distinct claims on a single Docker host.

