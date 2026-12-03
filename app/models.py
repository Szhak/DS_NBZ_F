from datetime import datetime
from uuid import UUID
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    StringConstraints,
)

from app.lifecycle import Status


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Input):
    email: EmailStr = Field(max_length=254)
    password: SecretStr = Field(min_length=10, max_length=128)


class CourierInput(Login):
    display_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
    ]


Address = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=3,
        max_length=240,
        pattern=r"^[^\x00-\x1f\x7f]+$",
    ),
]


class OrderInput(Input):
    pickup: Address
    dropoff: Address


class TransitionInput(Input):
    pass


class Account(BaseModel):
    id: UUID
    email: str
    role: Literal["sender", "courier", "admin"]


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class Delivery(BaseModel):
    id: UUID
    sender_id: UUID
    courier_id: UUID | None
    status: Status
    created_at: datetime


class Detail(Delivery):
    pickup: str
    dropoff: str


class Event(BaseModel):
    id: int
    actor_id: UUID
    status: Status
    occurred_at: datetime
