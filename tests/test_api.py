from tests.conftest import create, key, register_sender


def test_senders_can_reuse_the_same_key_without_sharing_orders(client, sender):
    other_sender = register_sender(client)
    shared_key = key()
    body = {"pickup": "Central Station", "dropoff": "Market Street"}
    deliveries = []
    for owner in (sender, other_sender):
        reply = client.post("/deliveries", headers={**owner, **shared_key}, json=body)
        assert reply.status_code == 201, reply.text
        deliveries.append(reply.json())

    first, second = deliveries
    assert first["id"] != second["id"]
    for owner, own, foreign in ((sender, first, second), (other_sender, second, first)):
        replay = client.post("/deliveries", headers={**owner, **shared_key}, json=body)
        assert replay.status_code == 201
        assert replay.json() == own
        foreign_path = "/deliveries/" + foreign["id"]
        assert client.get(foreign_path, headers=owner).status_code == 404
        assert client.post(foreign_path + "/cancel", headers={**owner, **key()}).status_code == 404

    for owner, own in ((sender, first), (other_sender, second)):
        listing = client.get("/deliveries", headers=owner)
        assert listing.status_code == 200
        assert [(row["id"], row["status"]) for row in listing.json()] == [(own["id"], "CREATED")]


def test_delivery(client, sender, couriers):
    path = create(client, sender)
    assert client.get(path, headers=sender).json()["pickup"] == "First avenue"
    assert (
        client.get("/deliveries?status=CREATED", headers=sender).json()[0]["id"]
        == path.split("/")[-1]
    )
    assert client.get("/courier/queue", headers=sender).status_code == 403
    assert client.get("/courier/queue", headers=couriers[0]).status_code == 200
    for action, expected in (
        ("claim", "ASSIGNED"),
        ("pickup", "PICKED_UP"),
        ("complete", "DELIVERED"),
    ):
        h = {**couriers[0], **key()}
        r = client.post(path + "/" + action, headers=h)
        assert r.json()["status"] == expected
        assert client.post(path + "/" + action, headers=h).json() == r.json()
        if action == "claim":
            assert (
                client.post(
                    path + "/pickup", headers={**couriers[1], **key()}
                ).status_code
                == 403
            )
            assert (
                client.post(path + "/cancel", headers={**sender, **key()}).status_code
                == 409
            )
    assert [
        x["status"] for x in client.get(path + "/history", headers=sender).json()
    ] == ["CREATED", "ASSIGNED", "PICKED_UP", "DELIVERED"]


def test_cancellation_and_privacy(client, sender, couriers):
    path = create(client, sender)
    assert client.get(path, headers=couriers[1]).status_code == 404
    assert client.get(path + "/history", headers=couriers[1]).status_code == 404
    assert (
        client.post(path + "/cancel", headers={**sender, **key()}).json()["status"]
        == "CANCELLED"
    )
    assert (
        client.post(path + "/claim", headers={**couriers[0], **key()}).status_code
        == 409
    )
    assert (
        client.post(
            "/deliveries",
            headers={**sender, **key()},
            json={"pickup": " ", "dropoff": "Main"},
        ).status_code
        == 422
    )
