from app.database import check_database


def test_database_connection_is_available():
    assert check_database() is True
