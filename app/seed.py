import os
from app.security import hash_password
from app.db import connect


def seed():
    if os.environ.get("DEMO_DATA", "1") != "1":
        return
    with connect() as db:
        for handle, role in (
            ("admin", "admin"),
            ("sender", "sender"),
            ("courier1", "courier"),
            ("courier2", "courier"),
        ):
            user = db.execute(
                "INSERT INTO users(email,password_hash,role) VALUES (%s,%s,%s) "
                "ON CONFLICT(email) DO NOTHING RETURNING id",
                (
                    handle + "@cityparcel.example",
                    hash_password("CityParcel-demo1"),
                    role,
                ),
            ).fetchone()
            if role == "courier" and user:
                db.execute(
                    "INSERT INTO courier_profiles VALUES (%s,%s)", (user["id"], handle)
                )


if __name__ == "__main__":
    seed()
