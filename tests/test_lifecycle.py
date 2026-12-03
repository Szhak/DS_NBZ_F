from itertools import product

import pytest

from app.lifecycle import Status, can_transition

ALLOWED = {
    (Status.CREATED, Status.CANCELLED),
    (Status.CREATED, Status.ASSIGNED),
    (Status.ASSIGNED, Status.PICKED_UP),
    (Status.PICKED_UP, Status.DELIVERED),
}


@pytest.mark.parametrize(("before", "after"), product(Status, repeat=2))
def test_transition_rules(before, after):
    assert can_transition(before.value, after) == ((before, after) in ALLOWED)
