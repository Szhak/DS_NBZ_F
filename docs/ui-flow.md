# CityParcel interface handoff

The workspace follows the role returned by `GET /accounts/me`. The mobile layout keeps the primary actions and the delivery status visible as rows wrap.

| Role | Primary workflow | Response to a state change |
| --- | --- | --- |
| Sender | Sign in or register, create a delivery with two addresses, filter deliveries, then open details and tracking. | Offer cancellation while a delivery is `CREATED`. Refresh the delivery after cancellation. |
| Courier | Open the available queue, claim a delivery, then record pickup and completion in its detail view. | Refresh the queue if another courier wins the claim. Show the route after a successful claim and refresh the tracking history after each successful update. |
| Administrator | Use a display name, email and password to create a courier account. | Show the provisioning result. Allow a delivery lookup by its full ID. |

An available queue row shows the delivery ID, creation time and state. Full addresses come from the delivery detail endpoint. It permits the sender, the assigned courier or an administrator. The API has no endpoint that lists a courier's existing assignments. A local assignment history, if provided, applies only to the browser that recorded those assignments.

## Request and feedback

- Use the existing REST paths through the gateway. Read the role from the account endpoint and use the bearer token for protected calls.
- Generate an idempotency key for each new write. If the client times out or storage returns 503, keep the same key and payload for its retry. After success, refresh the detail or list because the replay response reflects the original write.
- Show a conflict in context and refresh the affected list or detail. Keep the submitted addresses visible while confirming the outcome of a write. Make an unresolved claim recoverable after the order leaves the available queue.
- Treat current state, forms and action availability as separate from visual color. Every status badge uses text. Buttons support keyboard focus, and errors are announced.

## Prototype

Open [the clickable courier prototype](../frontend/prototype/index.html) locally to walk through a sample claim, pickup and delivery. The prototype uses sample data and runs independently of the API.
