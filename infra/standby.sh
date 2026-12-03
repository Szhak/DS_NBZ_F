#!/bin/sh
set -eu
# Publish the data directory only after the initial consistent copy finishes.
if [ ! -s "$PGDATA/PG_VERSION" ]; then
    tmp=$(mktemp -d /var/lib/postgresql/data/base.XXXXXX)
    pg_basebackup -d "host=primary user=parcel_repl application_name=parcel_standby" \
        -D "$tmp" -R -X stream --checkpoint=fast
    mv "$tmp" "$PGDATA"
fi
exec postgres -D "$PGDATA" -c hot_standby=on

