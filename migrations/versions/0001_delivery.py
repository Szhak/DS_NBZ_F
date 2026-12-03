"""Create the CityParcel delivery schema."""

from alembic import op

revision = "0001_delivery"
down_revision = None


def upgrade():
    op.execute("""
      CREATE TABLE users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email text NOT NULL UNIQUE CHECK (email = lower(email)),
        password_hash text NOT NULL,
        role text NOT NULL CHECK (role IN ('sender','courier','admin'))
      );
      CREATE TABLE courier_profiles (
        user_id uuid PRIMARY KEY REFERENCES users(id),
        display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 80)
      );
      CREATE TABLE deliveries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        sender_id uuid NOT NULL REFERENCES users(id),
        courier_id uuid REFERENCES courier_profiles(user_id),
        status text NOT NULL DEFAULT 'CREATED'
          CHECK (status IN ('CREATED','ASSIGNED','PICKED_UP','DELIVERED','CANCELLED')),
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK ((courier_id IS NULL) = (status IN ('CREATED','CANCELLED')))
      );
      CREATE INDEX ix_sender_orders ON deliveries(sender_id, created_at DESC, id);
      CREATE INDEX ix_queue ON deliveries(created_at, id) WHERE status='CREATED';
      CREATE TABLE delivery_addresses (
        delivery_id uuid REFERENCES deliveries(id),
        kind text CHECK (kind IN ('pickup','dropoff')),
        address text NOT NULL CHECK (length(trim(address)) BETWEEN 3 AND 240),
        PRIMARY KEY(delivery_id,kind)
      );
      CREATE TABLE delivery_events (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        delivery_id uuid NOT NULL REFERENCES deliveries(id),
        actor_id uuid NOT NULL REFERENCES users(id),
        status text NOT NULL CHECK (status IN ('CREATED','ASSIGNED','PICKED_UP','DELIVERED','CANCELLED')),
        occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        UNIQUE(delivery_id,status)
      );
      CREATE INDEX ix_event_history ON delivery_events(delivery_id,id);
      CREATE TABLE idempotency_keys (
        scope text NOT NULL,
        operation text NOT NULL,
        key text NOT NULL,
        request_hash text NOT NULL,
        result jsonb,
        PRIMARY KEY(scope,operation,key)
      );
    """)


def downgrade():
    for table in (
        "idempotency_keys",
        "delivery_events",
        "delivery_addresses",
        "deliveries",
        "courier_profiles",
        "users",
    ):
        op.execute(f"DROP TABLE {table}")
