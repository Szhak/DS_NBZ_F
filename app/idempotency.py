import hashlib
import hmac
import json
from typing import Annotated

from fastapi import Header, HTTPException
from fastapi.encoders import jsonable_encoder
from psycopg.types.json import Jsonb

from app.security import secret

Key = Annotated[
    str,
    Header(
        alias="Idempotency-Key",
        min_length=1,
        max_length=128,
        pattern=r"^[A-Za-z0-9._:-]+$",
    ),
]


def once(db, scope, operation, key, payload, perform):
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    digest = hmac.new(secret(), encoded, hashlib.sha256).hexdigest()
    args = (str(scope), operation, key)
    inserted = db.execute(
        "INSERT INTO idempotency_keys(scope,operation,key,request_hash) VALUES (%s,%s,%s,%s) "
        "ON CONFLICT DO NOTHING RETURNING key",
        (*args, digest),
    ).fetchone()
    if not inserted:
        saved = db.execute(
            "SELECT request_hash,result FROM idempotency_keys "
            "WHERE scope=%s AND operation=%s AND key=%s",
            args,
        ).fetchone()
        if not hmac.compare_digest(saved["request_hash"], digest):
            raise HTTPException(409, "Key already used with a different request")
        # A previous attempt may have committed locally after losing its
        # replication wait. Emit WAL before returning that stored response.
        db.execute(
            "UPDATE idempotency_keys SET result=result "
            "WHERE scope=%s AND operation=%s AND key=%s",
            args,
        )
        return saved["result"]

    result = jsonable_encoder(perform())
    db.execute(
        "UPDATE idempotency_keys SET result=%s WHERE scope=%s AND operation=%s AND key=%s",
        (Jsonb(result), *args),
    )
    return result
