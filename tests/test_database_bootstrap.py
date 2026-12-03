import os
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit
from uuid import uuid4

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from psycopg import sql

from app.seed import seed


EXPECTED_TABLES = {
    "alembic_version",
    "courier_profiles",
    "deliveries",
    "delivery_addresses",
    "delivery_events",
    "idempotency_keys",
    "users",
}
EXPECTED_USERS = {
    ("admin@cityparcel.example", "admin"),
    ("sender@cityparcel.example", "sender"),
    ("courier1@cityparcel.example", "courier"),
    ("courier2@cityparcel.example", "courier"),
}


def schema_url(database_url, schema):
    parts = urlsplit(database_url)
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    query["options"] = f"{query.get('options', '')} -c search_path={schema}".strip()
    return urlunsplit(parts._replace(query=urlencode(query, quote_via=quote)))


def rows(db, schema):
    with psycopg.connect(schema_url(db, schema)) as connection:
        tables = connection.execute(
            "SELECT tablename FROM pg_tables WHERE schemaname = %s", (schema,)
        ).fetchall()
        revision = connection.execute("SELECT version_num FROM alembic_version").fetchall()
        users = connection.execute("SELECT id, email, role FROM users ORDER BY email").fetchall()
        couriers = connection.execute(
            "SELECT user_id, display_name FROM courier_profiles ORDER BY display_name"
        ).fetchall()
    return {table for (table,) in tables}, revision, users, couriers


def test_migrate_and_seed_empty_schema_twice(monkeypatch):
    database_url = os.environ.get("MIGRATION_DATABASE_URL") or os.environ.get("DATABASE_URL")
    if not database_url:
        pytest.skip("PostgreSQL URL required for the migration smoke test")

    schema = "parcel_smoke_" + uuid4().hex
    with psycopg.connect(database_url, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        try:
            monkeypatch.setenv("DATABASE_URL", schema_url(database_url, schema))
            monkeypatch.setenv("DEMO_DATA", "1")
            config = Config("alembic.ini")

            command.upgrade(config, "head")
            seed()
            first = rows(database_url, schema)
            tables, revision, users, couriers = first
            assert tables == EXPECTED_TABLES
            assert revision == [("0001_delivery",)]
            assert {(email, role) for _, email, role in users} == EXPECTED_USERS
            assert {user_id for user_id, _ in couriers} == {
                user_id for user_id, _, role in users if role == "courier"
            }

            command.upgrade(config, "head")
            seed()
            assert rows(database_url, schema) == first
        finally:
            admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))
