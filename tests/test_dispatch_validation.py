from tests.conftest import create, key


def test_claim_rejects_unexpected_body_without_changing_saved_response(client, sender, couriers):
    path = create(client, sender)
    headers = {**couriers[0], **key()}
    before = client.post(path + "/claim", headers=headers, json={"force": True})
    assert before.status_code == 422, before.text

    claim = client.post(path + "/claim", headers=headers, json={})
    assert claim.status_code == 200, claim.text
    after = client.post(path + "/claim", headers=headers, json={"force": True})
    assert after.status_code == 422, after.text

    replay = client.post(path + "/claim", headers=headers)
    assert replay.status_code == 200, replay.text
    assert replay.json() == claim.json()
    history = client.get(path + "/history", headers=sender)
    assert history.status_code == 200, history.text
    assert [event["status"] for event in history.json()] == ["CREATED", "ASSIGNED"]
