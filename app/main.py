import os

import psycopg
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app import accounts, orders, dispatch
from app.db import connect

api = FastAPI(
    title="CityParcel",
    version="1.0.0",
    description="Sender orders, courier dispatch and delivery tracking. "
    "Supply a distinct Idempotency-Key for each business write. "
    "Repeat the same key and payload after a timeout.",
)
api.include_router(accounts.router)
api.include_router(orders.router)
api.include_router(dispatch.router)


@api.exception_handler(psycopg.OperationalError)
def storage_error(request: Request, exc: Exception):
    return JSONResponse(
        status_code=503, content={"detail": "Storage temporarily unavailable"}
    )


@api.get("/health", tags=["Operations"])
def health():
    with connect() as db:
        db.execute("SELECT 1")
    return {"status": "ready", "replica": os.environ.get("INSTANCE", "local")}
