from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.database import check_database_health, init_db
from app.logging_config import setup_logging
from app.routers import transcriptions, websocket
from app.services.whisper_service import whisper_service

setup_logging()
logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize database schema on startup."""
    logger.info("Starting %s in '%s' mode...", settings.APP_NAME, settings.APP_ENV)
    init_db()
    yield
    logger.info("Shutting down %s...", settings.APP_NAME)


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Real-Time Multilingual Speech-to-Text API powered by Faster-Whisper, FastAPI, WebSockets, and MySQL.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "An unexpected server error occurred."},
    )



@app.get("/health", tags=["Health"])
def health_check():
    db_ok, db_detail = check_database_health()

    response_data = {
        "status": "ok" if db_ok else "degraded",
        "database": db_detail,
        "whisper_model_size": settings.WHISPER_MODEL_SIZE,
        "whisper_loaded": whisper_service.is_loaded,
        "active_ws_connections": len(websocket.manager.active_connections),
    }

    return JSONResponse(
        status_code=(
            status.HTTP_200_OK
            if db_ok
            else status.HTTP_503_SERVICE_UNAVAILABLE
        ),
        content=response_data,
    )



@app.post("/api/model/warmup", tags=["Health"])
def warmup_model():
    loaded = whisper_service.preload()
    if not loaded:
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"loaded": False, "detail": "Failed to load Faster-Whisper model."},
        )
    return {"loaded": True, "model_size": settings.WHISPER_MODEL_SIZE}


app.include_router(transcriptions.router)
app.include_router(websocket.router)
