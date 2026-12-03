from fastapi import APIRouter, Depends, HTTPException

from app.auth import current, issue, role
from app.security import hash_password, matches
from app.db import connect
from app.idempotency import Key, once
from app.models import Account, CourierInput, Login, Token

router = APIRouter(tags=["Accounts"])


def create_account(body, key, role_name, scope):
    email = str(body.email).lower()
    payload = body.model_dump()
    payload.update(email=email, password=body.password.get_secret_value())
    with connect(write=True) as db:

        def insert():
            row = db.execute(
                "INSERT INTO users(email,password_hash,role) VALUES (%s,%s,%s) "
                "ON CONFLICT(email) DO NOTHING RETURNING id,email,role",
                (email, hash_password(payload["password"]), role_name),
            ).fetchone()
            if not row:
                raise HTTPException(409, "Email already registered")
            if role_name == "courier":
                db.execute(
                    "INSERT INTO courier_profiles VALUES (%s,%s)",
                    (row["id"], body.display_name),
                )
            return row

        return once(db, scope, "register-" + role_name, key, payload, insert)


@router.post("/accounts", response_model=Account, status_code=201)
def register(body: Login, key: Key):
    return create_account(body, key, "sender", "signup/" + str(body.email).lower())


@router.post("/auth/login", response_model=Token)
def login(body: Login):
    with connect() as db:
        user = db.execute(
            "SELECT id,password_hash FROM users WHERE email=%s",
            (str(body.email).lower(),),
        ).fetchone()
    if not user or not matches(body.password.get_secret_value(), user["password_hash"]):
        raise HTTPException(401, "Invalid email or password")
    return {"access_token": issue(user["id"])}


@router.get("/accounts/me", response_model=Account)
def profile(user=Depends(current)):
    return user


@router.post("/admin/couriers", response_model=Account, status_code=201)
def create_courier(body: CourierInput, key: Key, admin=Depends(role("admin"))):
    return create_account(body, key, "courier", admin["id"])
