from enum import Enum


class Status(str, Enum):
    CREATED = "CREATED"
    ASSIGNED = "ASSIGNED"
    PICKED_UP = "PICKED_UP"
    DELIVERED = "DELIVERED"
    CANCELLED = "CANCELLED"


PREVIOUS = {
    Status.ASSIGNED: Status.CREATED,
    Status.CANCELLED: Status.CREATED,
    Status.PICKED_UP: Status.ASSIGNED,
    Status.DELIVERED: Status.PICKED_UP,
}


def can_transition(current: Status | str, target: Status) -> bool:
    return PREVIOUS.get(target) == current
