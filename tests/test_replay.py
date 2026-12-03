import httpx
from tests.conftest import create, key

REPLICAS = ["http://api1:8000","http://api2:8000"]


def test_claim_replay_after_pickup_keeps_current_state(client, sender, couriers):
    path = create(client, sender)
    courier = couriers[0]
    claim_headers = {**courier, **key()}
    with httpx.Client(timeout=12) as http:
        claim = http.post(REPLICAS[0] + path + "/claim", headers=claim_headers)
        assert claim.status_code == 200, claim.text
        assert claim.json()["status"] == "ASSIGNED"

        pickup = http.post(REPLICAS[0] + path + "/pickup", headers={**courier, **key()})
        assert pickup.status_code == 200, pickup.text
        assert pickup.json()["status"] == "PICKED_UP"

        replay = http.post(REPLICAS[1] + path + "/claim", headers=claim_headers)
        assert replay.status_code == 200, replay.text
        assert replay.json() == claim.json()

        current = http.get(REPLICAS[1] + path, headers=sender)
        events = http.get(REPLICAS[1] + path + "/history", headers=sender)
        assert current.status_code == events.status_code == 200
        assert current.json()["status"] == "PICKED_UP"
        assert current.json()["courier_id"] == claim.json()["courier_id"]
        assert [event["status"] for event in events.json()] == ["CREATED", "ASSIGNED", "PICKED_UP"]


def test_lost_response(client, sender):
    headers = {**sender, **key()}
    body = {"pickup": "Oak Lane", "dropoff": "Pine Lane"}
    with httpx.stream(
        "POST", REPLICAS[0] + "/deliveries", headers=headers, json=body
    ) as original:
        assert original.status_code == 201
        # Discard the committed response before consuming its body.
    retried = httpx.post(REPLICAS[1] + "/deliveries", headers=headers, json=body)
    assert retried.status_code == 201
    orders = client.get("/deliveries", headers=sender).json()
    assert [order["id"] for order in orders] == [retried.json()["id"]]
    assert (
        httpx.post(
            REPLICAS[1] + "/deliveries",
            headers=headers,
            json={**body, "dropoff": "New Road"},
        ).status_code
        == 409
    )
