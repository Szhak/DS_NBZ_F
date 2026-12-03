from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import current, role
from app.db import connect
from app.idempotency import Key, once
from app.lifecycle import Status
from app.models import Delivery, Detail, Event, OrderInput

router = APIRouter(prefix="/deliveries", tags=["Deliveries"])


def add_event(db, delivery, actor):
    db.execute(
        "INSERT INTO delivery_events(delivery_id,actor_id,status) VALUES (%s,%s,%s)",
        (delivery["id"], actor, delivery["status"]),
    )


def visible(db, order_id, user):
    row = db.execute("SELECT * FROM deliveries WHERE id=%s", (order_id,)).fetchone()
    if not row or (
        user["role"] != "admin"
        and user["id"] not in (row["sender_id"], row["courier_id"])
    ):
        raise HTTPException(404, "Delivery not found")
    return row


@router.post("", response_model=Delivery, status_code=201)
def create(body: OrderInput, key: Key, user=Depends(role("sender"))):
    with connect(write=True) as db:

        def insert():
            row = db.execute(
                "INSERT INTO deliveries(sender_id) VALUES (%s) RETURNING *",
                (user["id"],),
            ).fetchone()
            db.execute(
                "INSERT INTO delivery_addresses VALUES (%s,'pickup',%s),(%s,'dropoff',%s)",
                (row["id"], body.pickup, row["id"], body.dropoff),
            )
            add_event(db, row, user["id"])
            return row

        return once(db, user["id"], "create-delivery", key, body.model_dump(), insert)


@router.get("", response_model=list[Delivery])
def orders(
    status: Status | None = None,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user=Depends(role("sender")),
):
    with connect() as db:
        return db.execute(
            "SELECT * FROM deliveries WHERE sender_id=%s "
            "AND (%s::text IS NULL OR status=%s) ORDER BY created_at DESC,id "
            "LIMIT %s OFFSET %s",
            (user["id"], status, status, limit, offset),
        ).fetchall()


@router.get("/{order_id}", response_model=Detail)
def detail(order_id: UUID, user=Depends(current)):
    with connect() as db:
        row = visible(db, order_id, user)
        addresses = db.execute(
            "SELECT kind,address FROM delivery_addresses WHERE delivery_id=%s",
            (order_id,),
        ).fetchall()
        return {**row, **{a["kind"]: a["address"] for a in addresses}}


@router.get("/{order_id}/history", response_model=list[Event])
def history(order_id: UUID, user=Depends(current)):
    with connect() as db:
        visible(db, order_id, user)
        return db.execute(
            "SELECT id,actor_id,status,occurred_at FROM delivery_events "
            "WHERE delivery_id=%s ORDER BY id",
            (order_id,),
        ).fetchall()
