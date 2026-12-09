from datetime import datetime, timezone
from typing import Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class TranscriptionBase(BaseModel):
    transcription_text: str = Field(
        ...,
        min_length=1,
        max_length=200000,
        description="Transcribed text content",
    )
    detected_language: str = Field(
        default="unknown",
        max_length=64,
        description="Detected language code or label (e.g., en, hi, mixed)",
    )
    duration: float = Field(
        default=0.0,
        ge=0.0,
        le=86400.0,
        description="Recording duration in seconds",
    )

    @field_validator("transcription_text")
    @classmethod
    def validate_text_not_blank(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("transcription_text cannot be empty or whitespace only.")
        return cleaned

    @field_validator("detected_language")
    @classmethod
    def normalize_language(cls, v: str) -> str:
        cleaned = v.strip()
        return cleaned or "unknown"


class TranscriptionCreate(TranscriptionBase):
    session_id: Optional[str] = Field(
        default=None,
        max_length=64,
        description="Optional client session ID to prevent duplicate saves",
    )

    @field_validator("session_id")
    @classmethod
    def normalize_session_id(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class TranscriptionUpdate(BaseModel):
    transcription_text: Optional[str] = Field(default=None, min_length=1, max_length=200000)
    detected_language: Optional[str] = Field(default=None, max_length=64)
    duration: Optional[float] = Field(default=None, ge=0.0, le=86400.0)

    @field_validator("transcription_text")
    @classmethod
    def validate_optional_text(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("transcription_text cannot be empty or whitespace only.")
        return cleaned

    @field_validator("detected_language")
    @classmethod
    def validate_optional_language(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or "unknown"


class TranscriptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    transcription_text: str
    detected_language: str
    duration: float
    session_id: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at", mode="after")
    @classmethod
    def ensure_utc(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            return v.replace(tzinfo=timezone.utc)
        return v


class TranscriptionListResponse(BaseModel):
    items: List[TranscriptionResponse]
    filtered_count: int
    total_count: int
    today_count: int
    total_duration: float
    language_breakdown: Dict[str, int]
