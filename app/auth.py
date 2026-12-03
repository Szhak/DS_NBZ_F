from datetime import datetime, timedelta, timezone
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

from app.db import connect
from app.security import secret

bearer = HTTPBearer(auto_error=False)


def issue(user_id):
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {
            "sub": str(user_id),
            "iat": now,
            "exp": now + timedelta(hours=1),
            "iss": "cityparcel",
        },
        secret(),
        algorithm="HS256",
    )


def current(token: HTTPAuthorizationCredentials | None = Depends(bearer)):
    unauthorized = HTTPException(
        401, "Valid bearer token required", headers={"WWW-Authenticate": "Bearer"}
    )
    if token is None:
        raise unauthorized
    try:
        claims = jwt.decode(
            token.credentials,
            secret(),
            algorithms=["HS256"],
            issuer="cityparcel",
            options={"require": ["sub", "exp", "iat", "iss"]},
        )
        identity = UUID(claims["sub"])
    except (jwt.InvalidTokenError, ValueError):
        raise unauthorized
    with connect() as db:
        user = db.execute(
            "SELECT id,email,role FROM users WHERE id=%s", (identity,)
        ).fetchone()
    if not user:
        raise unauthorized
    return user


def role(name):
    def check(user=Depends(current)):
        if user["role"] != name:
            raise HTTPException(403, f"{name.capitalize()} role required")
        return user

    return check
