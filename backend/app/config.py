from functools import lru_cache
from typing import List, Optional
from urllib.parse import quote_plus

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables / .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Real-Time Multilingual Speech-to-Text API"
    APP_ENV: str = "development"
    LOG_LEVEL: str = "INFO"

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # MySQL Settings
    DB_HOST: str = "localhost"
    DB_PORT: int = 3306
    DB_USER: str = "root"
    DB_PASSWORD: str = ""
    DB_NAME: str = "speech_to_text_db"
    DATABASE_URL: Optional[str] = None

    # Faster-Whisper Settings
    WHISPER_MODEL_SIZE: str = "base"
    WHISPER_DEVICE: str = "cpu"
    WHISPER_COMPUTE_TYPE: str = "int8"
    WHISPER_CPU_THREADS: int = 4
    WHISPER_DEFAULT_LANGUAGE: Optional[str] = None
    WHISPER_VAD_FILTER: bool = True

    # Real-Time Audio Pipeline Settings
    AUDIO_SAMPLE_RATE: int = 16000
    PARTIAL_TRANSCRIBE_INTERVAL_SEC: float = 1.2
    MIN_AUDIO_WINDOW_SEC: float = 0.8
    MAX_ACTIVE_BUFFER_SEC: float = 18.0
    SILENCE_COMMIT_SEC: float = 1.1
    RMS_SILENCE_THRESHOLD: float = 0.008

    @property
    def cors_origins_list(self) -> List[str]:
        origins = [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]
        return origins or ["http://localhost:5173"]

    @property
    def sqlalchemy_database_url(self) -> str:
        if self.DATABASE_URL and self.DATABASE_URL.strip():
            url = self.DATABASE_URL.strip()
            if url.startswith("mysql://"):
                url = url.replace("mysql://", "mysql+pymysql://", 1)
            return url
        user = quote_plus(self.DB_USER)
        password = quote_plus(self.DB_PASSWORD)
        return (
            f"mysql+pymysql://{user}:{password}"
            f"@{self.DB_HOST}:{self.DB_PORT}/{self.DB_NAME}?charset=utf8mb4"
        )

    @property
    def default_language(self) -> Optional[str]:
        if not self.WHISPER_DEFAULT_LANGUAGE:
            return None
        val = self.WHISPER_DEFAULT_LANGUAGE.strip().lower()
        return None if val in ("", "auto", "none") else val


@lru_cache
def get_settings() -> Settings:
    return Settings()
