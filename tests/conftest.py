from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import api


@pytest.fixture(scope="session")
def client():
    with TestClient(api) as session:
        yield session


def credentials(client, email, password="CityParcel-demo1"):
    response = client.post("/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["access_token"]}


def key():
    return {"Idempotency-Key": uuid4().hex}


def register_sender(client):
    email = uuid4().hex + "@example.com"
    reply = client.post(
        "/accounts",
        json={"email": email, "password": "CityParcel-demo1"},
        headers=key(),
    )
    assert reply.status_code == 201, reply.text
    return credentials(client, email)


@pytest.fixture
def sender(client):
    return register_sender(client)


@pytest.fixture(scope="session")
def couriers(client):
    return [
        credentials(client, k + "@cityparcel.example") for k in ("courier1", "courier2")
    ]


def create(client, sender):
    r = client.post(
        "/deliveries",
        headers={**sender, **key()},
        json={"pickup": "First avenue", "dropoff": "Main road"},
    )
    assert r.status_code == 201, r.text
    return "/deliveries/" + r.json()["id"]
