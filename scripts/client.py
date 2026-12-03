import json
import os
from urllib.request import Request, urlopen
from uuid import uuid4


BASE = os.environ.get(
    "CITYPARCEL_URL", "http://127.0.0.1:" + os.environ.get("CITYPARCEL_PORT", "18087")
)


def request(path, token=None, payload=None, key=None, timeout=12):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if key:
        headers["Idempotency-Key"] = key
    data = json.dumps(payload).encode() if payload is not None else None
    with urlopen(
        Request(BASE + path, data=data, headers=headers), timeout=timeout
    ) as reply:
        return json.load(reply)


def login(handle):
    return request(
        "/auth/login",
        payload={
            "email": handle + "@cityparcel.example",
            "password": "CityParcel-demo1",
        },
    )["access_token"]


def create(sender, key=None):
    return request(
        "/deliveries",
        sender,
        {"pickup": "Oak Street 12", "dropoff": "Main Avenue 3"},
        key or uuid4().hex,
    )
