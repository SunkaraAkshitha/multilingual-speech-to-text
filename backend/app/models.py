from sqlalchemy import Column, DateTime, Float, Integer, String, Text
from sqlalchemy.sql import func

from app.database import Base


class Transcription(Base):
    """ORM model for saved speech-to-text transcriptions."""

    __tablename__ = "transcriptions"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    transcription_text = Column(Text, nullable=False)
    detected_language = Column(String(64), nullable=False, default="unknown", index=True)
    duration = Column(Float, nullable=False, default=0.0)
    session_id = Column(String(64), nullable=True, unique=True, index=True)
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True,
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
