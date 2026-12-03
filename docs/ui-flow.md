# CityParcel interface handoff

The application uses the same workspace layout for senders, couriers, and administrators. Navigation follows the role returned by `GET /accounts/me` after sign-in. The mobile layout places the same actions above the content and gives each delivery row room to wrap.

| Role | Primary workflow | Response to a state change |
| --- | --- | --- |
| Sender | Sign in or register, create a delivery with two addresses, filter deliveries, then open details and tracking. | Offer cancellation while a delivery is `CREATED`. Refresh the delivery after cancellation. |
| Courier | Open the available queue, claim a delivery, then record pickup and completion in its detail view. | Refresh the queue if another courier wins the claim. Show the route after a successful claim and refresh the tracking history after each successful update. |
| Administrator | Open API documentation from the workspace to create a courier account with an email, password and display name. | Check the provisioning response in Swagger. The API supports looking up a delivery by ID for details and history. |

An available queue row shows the delivery ID, creation time and state. Full addresses come from the delivery detail endpoint. It permits the sender, the assigned courier or an administrator. The API has no endpoint that lists a courier's existing assignments. A local assignment history, if provided, applies only to the browser that recorded those assignments.

## Request and feedback

- Use the existing REST paths through the gateway. Read the role from the account endpoint and use the bearer token for protected calls.
- Generate an idempotency key for each new write. If the client times out or storage returns 503, keep the same key and payload for its retry. After success, refresh the detail or list because the replay response reflects the original write.
- Show a conflict in context and refresh the affected list or detail. Keep the form values available when a write fails.
- Treat current state, forms and action availability as separate from visual color. Every status badge uses text. Buttons support keyboard focus, and errors are announced.

## Reusable interface elements

`AppShell` renders the workspace navigation and account controls. `AuthShell` frames sign-in and account registration. The first heading on each workspace page comes from `PageHeader`, with related information grouped in `Panel`. Use `StatusBadge` for the API state, `Notice` for feedback, and `Timeline` for tracking events in API order.

Open [the clickable courier prototype](../frontend/prototype/index.html) locally to walk through a sample claim, pickup and delivery. The prototype uses sample data and runs independently of the API.
