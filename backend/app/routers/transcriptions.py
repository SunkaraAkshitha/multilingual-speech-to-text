from datetime import date
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import (
    TranscriptionCreate,
    TranscriptionListResponse,
    TranscriptionResponse,
    TranscriptionUpdate,
)
from app.services import transcription_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/transcriptions", tags=["Transcriptions"])


@router.get("", response_model=TranscriptionListResponse)
def list_transcriptions(
    search: Optional[str] = Query(default=None, max_length=200, description="Search transcription text or language"),
    date_from: Optional[date] = Query(default=None, description="Start date (YYYY-MM-DD)"),
    date_to: Optional[date] = Query(default=None, description="End date (YYYY-MM-DD)"),
    language: Optional[str] = Query(default=None, max_length=64, description="Filter by language"),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="date_from cannot be after date_to.",
        )
    return transcription_service.list_transcriptions(
        db=db,
        search=search,
        date_from=date_from,
        date_to=date_to,
        language=language,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=TranscriptionResponse, status_code=status.HTTP_201_CREATED)
def create_transcription(
    payload: TranscriptionCreate,
    db: Session = Depends(get_db),
):
    record = transcription_service.create_transcription(db, payload)
    logger.info("Saved transcription id=%s lang=%s duration=%.2fs", record.id, record.detected_language, record.duration)
    return record


@router.get("/{transcription_id}", response_model=TranscriptionResponse)
def get_transcription(
    transcription_id: int,
    db: Session = Depends(get_db),
):
    record = transcription_service.get_transcription(db, transcription_id)
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Transcription {transcription_id} not found.",
        )
    return record


@router.put("/{transcription_id}", response_model=TranscriptionResponse)
def update_transcription(
    transcription_id: int,
    payload: TranscriptionUpdate,
    db: Session = Depends(get_db),
):
    if (
        payload.transcription_text is None
        and payload.detected_language is None
        and payload.duration is None
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one field must be provided for update.",
        )

    record = transcription_service.update_transcription(db, transcription_id, payload)
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Transcription {transcription_id} not found.",
        )
    logger.info("Updated transcription id=%s", transcription_id)
    return record


@router.delete("/{transcription_id}", status_code=status.HTTP_200_OK)
def delete_transcription(
    transcription_id: int,
    db: Session = Depends(get_db),
):
    deleted = transcription_service.delete_transcription(db, transcription_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Transcription {transcription_id} not found.",
        )
    logger.info("Deleted transcription id=%s", transcription_id)
    return {"deleted": True, "id": transcription_id}
