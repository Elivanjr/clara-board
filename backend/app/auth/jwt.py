from datetime import datetime, timedelta, timezone

import jwt

from app.config import jwt_expire_minutes, jwt_secret_key


def create_access_token(user_id: int) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {"sub": str(user_id), "iat": now, "exp": now + timedelta(minutes=jwt_expire_minutes())},
        jwt_secret_key(),
        algorithm="HS256",
    )


def decode_access_token(token: str) -> dict:
    return jwt.decode(token, jwt_secret_key(), algorithms=["HS256"])
