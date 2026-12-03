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
