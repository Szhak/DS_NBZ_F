import hashlib
import hmac
import os
import secrets
from pathlib import Path


def secret():
    return Path(os.environ["APP_SECRET_FILE"]).read_bytes().strip()


def hash_password(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 << 20
    )
    return salt.hex() + "." + digest.hex()


def matches(password, encoded):
    salt, expected = encoded.split(".")
    actual = hashlib.scrypt(
        password.encode(), salt=bytes.fromhex(salt), n=2**15, r=8, p=1, maxmem=64 << 20
    )
    return hmac.compare_digest(actual, bytes.fromhex(expected))
