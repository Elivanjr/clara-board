"""FastAPI application entry point."""

from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

from app.api.auth import router as auth_router
from app.api.board import router as board_router
from app.api.chat import router as chat_router
from app.api.rooms import router as rooms_router
from app.database import check_database
from app.services.event_bus import event_bus


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Start and stop the PostgreSQL event listener with the API process."""

    await event_bus.start()
    try:
        yield
    finally:
        await event_bus.stop()

app = FastAPI(title="C.L.A.R.A.", lifespan=lifespan)
app.include_router(auth_router)
app.include_router(rooms_router)
app.include_router(board_router)
app.include_router(chat_router)


@app.middleware("http")
async def revalidate_frontend_assets(request, call_next):
    """Prevent browsers from keeping stale HTML, CSS, or JavaScript locally."""

    response = await call_next(request)
    path = request.url.path
    if path == "/" or path.endswith((".html", ".css", ".js")):
        response.headers["Cache-Control"] = "no-cache, must-revalidate"
    return response


@app.get("/health")
def health() -> dict[str, str]:
    """Report application and PostgreSQL availability."""

    if not check_database():
        raise HTTPException(status_code=503, detail="database unavailable")
    return {"status": "ok", "database": "ok"}


frontend_dir = Path(__file__).resolve().parents[1] / "frontend"
if not frontend_dir.is_dir():
    frontend_dir = Path(__file__).resolve().parents[2] / "frontend"
app.mount("/", StaticFiles(directory=frontend_dir, html=True), name="frontend")
