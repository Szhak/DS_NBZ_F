#!/bin/sh
set -eu
psql --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    --set=replica_password="$REPL_PASSWORD" --set=app_password="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE parcel_repl WITH LOGIN REPLICATION PASSWORD :'replica_password';
CREATE ROLE parcel_api WITH LOGIN PASSWORD :'app_password';
GRANT USAGE ON SCHEMA public TO parcel_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO parcel_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO parcel_api;
SQL
echo 'host replication parcel_repl all scram-sha-256' >> "$PGDATA/pg_hba.conf"

