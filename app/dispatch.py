from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import role
from app.db import connect
from app.idempotency import Key, once
from app.lifecycle import Status, can_transition
from app.models import Delivery, TransitionInput
from app.orders import add_event

router = APIRouter(tags=["Dispatch"])


@router.get("/courier/queue", response_model=list[Delivery])
def queue(
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    courier=Depends(role("courier")),
):
    with connect() as db:
        return db.execute(
            "SELECT * FROM deliveries WHERE status='CREATED' "
            "ORDER BY created_at,id LIMIT %s OFFSET %s",
            (limit, offset),
        ).fetchall()


def transition(order_id, user, key, target):
    with connect(write=True) as db:

        def change():
            row = db.execute(
                "SELECT * FROM deliveries WHERE id=%s FOR UPDATE", (order_id,)
            ).fetchone()
            if not row:
                raise HTTPException(404, "Delivery not found")
            if target == Status.CANCELLED and row["sender_id"] != user["id"]:
                raise HTTPException(404, "Delivery not found")
            if (
                target in (Status.PICKED_UP, Status.DELIVERED)
                and row["courier_id"] != user["id"]
            ):
                raise HTTPException(403, "Assigned courier required")
            if not can_transition(row["status"], target):
                raise HTTPException(409, "Delivery state has changed")
            courier_id = user["id"] if target == Status.ASSIGNED else row["courier_id"]
            updated = db.execute(
                "UPDATE deliveries SET status=%s,courier_id=%s WHERE id=%s RETURNING *",
                (target.value, courier_id, order_id),
            ).fetchone()
            add_event(db, updated, user["id"])
            return updated

        return once(
            db, user["id"], target.value, key, {"delivery_id": str(order_id)}, change
        )


@router.post("/deliveries/{order_id}/cancel", response_model=Delivery)
def cancel(
    order_id: UUID,
    key: Key,
    body: TransitionInput | None = None,
    user=Depends(role("sender")),
):
    return transition(order_id, user, key, Status.CANCELLED)


@router.post("/deliveries/{order_id}/claim", response_model=Delivery)
def claim(
    order_id: UUID,
    key: Key,
    body: TransitionInput | None = None,
    user=Depends(role("courier")),
):
    return transition(order_id, user, key, Status.ASSIGNED)


@router.post("/deliveries/{order_id}/pickup", response_model=Delivery)
def pickup(
    order_id: UUID,
    key: Key,
    body: TransitionInput | None = None,
    user=Depends(role("courier")),
):
    return transition(order_id, user, key, Status.PICKED_UP)


@router.post("/deliveries/{order_id}/complete", response_model=Delivery)
def complete(
    order_id: UUID,
    key: Key,
    body: TransitionInput | None = None,
    user=Depends(role("courier")),
):
    return transition(order_id, user, key, Status.DELIVERED)
