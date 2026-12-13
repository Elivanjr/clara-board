FROM ghcr.io/astral-sh/uv:0.13.10 AS uv
FROM python:3.12-slim-bookworm

COPY --from=uv /uv /uvx /bin/

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

COPY backend/pyproject.toml backend/uv.lock backend/alembic.ini .python-version ./
RUN uv sync --locked --group dev

COPY backend/app ./app
COPY backend/tests ./tests
COPY backend/migrations ./migrations
COPY frontend ./frontend

CMD ["sh", "-c", "uv run --locked alembic upgrade head && uv run --locked uvicorn app.main:app --host 0.0.0.0 --port 8000"]
