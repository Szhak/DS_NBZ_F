from uuid import uuid4
from client import create, login, request


sender = login("sender")
courier = login("courier1")
key = uuid4().hex
order = create(sender, key)
assert create(sender, key)["id"] == order["id"]
path = "/deliveries/" + order["id"]
print("Delivery", order["id"], "survived a retry")
for action in ("claim", "pickup", "complete"):
    print(request(path + "/" + action, courier, {}, uuid4().hex)["status"])
for event in request(path + "/history", sender):
    print(event["occurred_at"], event["status"])
