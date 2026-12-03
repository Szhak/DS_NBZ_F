from uuid import uuid4


from app.security import hash_password, matches
from tests.conftest import credentials, key


def test_password_hash():
    a, b = hash_password("secret words"), hash_password("secret words")
    assert a != b and matches("secret words", a) and not matches("wrong", a)


def test_accounts(client, sender):
    body = {
        "email": uuid4().hex + "@example.com",
        "password": "CityParcel-demo1",
        "display_name": "Alex",
    }
    assert client.get("/accounts/me").status_code == 401
    assert client.get("/accounts/me", headers=sender).json()["role"] == "sender"
    assert (
        client.post(
            "/admin/couriers", headers={**sender, **key()}, json=body
        ).status_code
        == 403
    )
    admin = credentials(client, "admin@cityparcel.example")
    headers = {**admin, **key()}
    a = client.post("/admin/couriers", headers=headers, json=body)
    assert a.status_code == 201
    assert a.json() == client.post("/admin/couriers", headers=headers, json=body).json()
    assert (
        client.post(
            "/auth/login", json={"email": body["email"], "password": "wrong-password"}
        ).status_code
        == 401
    )


def test_register_retry(client):
    body = {"email": uuid4().hex + "@example.com", "password": "CityParcel-demo1"}
    headers = key()
    first = client.post("/accounts", json=body, headers=headers)
    assert first.status_code == 201
    assert first.json() == client.post("/accounts", json=body, headers=headers).json()
    assert (
        client.post(
            "/accounts",
            json={**body, "password": "A-different-password"},
            headers=headers,
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/accounts", json={**body, "role": "admin"}, headers=key()
        ).status_code
        == 422
    )
