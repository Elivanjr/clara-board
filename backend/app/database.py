"""SQLAlchemy engine and database connectivity helpers."""

from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker

from app.config import database_url

engine = create_engine(
    database_url(),
    connect_args={"connect_timeout": 3},
    pool_pre_ping=True,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def check_database() -> bool:
    """Check whether PostgreSQL accepts a simple query."""

    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return False
    return True
