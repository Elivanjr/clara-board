"""Application configuration loaded from environment variables."""

import os


def database_url() -> str:
    """Return the configured SQLAlchemy database URL."""

    value = os.getenv("DATABASE_URL")
    if not value:
        raise RuntimeError("DATABASE_URL is not configured")
    return value


def jwt_secret_key() -> str:
    value = os.getenv("JWT_SECRET_KEY")
    if not value:
        raise RuntimeError("JWT_SECRET_KEY is not configured")
    return value


def jwt_expire_minutes() -> int:
    return int(os.getenv("JWT_EXPIRE_MINUTES", "30"))
