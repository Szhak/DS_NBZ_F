import pytest

from tests.conftest import key


@pytest.mark.parametrize("address", ["Main\x00 Street", "Main\nStreet"])
def test_delivery_rejects_control_characters(client, sender, address):
    reply = client.post(
        "/deliveries",
        headers={**sender, **key()},
        json={"pickup": address, "dropoff": "Central Station"},
    )
    assert reply.status_code == 422, reply.text
    listing = client.get("/deliveries", headers=sender)
    assert listing.status_code == 200, listing.text
    assert listing.json() == []
