from datetime import date, datetime, time, timedelta, timezone
from typing import Dict, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import Transcription
from app.schemas import TranscriptionCreate, TranscriptionListResponse, TranscriptionUpdate


def _local_day_range_utc(target_date: date) -> Tuple[datetime, datetime]:
    """Convert a local calendar date into naive UTC [start, end) bounds."""
    local_tz = datetime.now().astimezone().tzinfo
    start_local = datetime.combine(target_date, time.min).replace(tzinfo=local_tz)
    end_local = start_local + timedelta(days=1)
    start_utc = start_local.astimezone(timezone.utc).replace(tzinfo=None)
    end_utc = end_local.astimezone(timezone.utc).replace(tzinfo=None)
    return start_utc, end_utc


def list_transcriptions(
    db: Session,
    search: Optional[str] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    language: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> TranscriptionListResponse:
    """Query transcriptions with search, date range, language filters, and summary stats."""
    query = db.query(Transcription)

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        query = query.filter(
            (Transcription.transcription_text.ilike(pattern))
            | (Transcription.detected_language.ilike(pattern))
        )

    if date_from:
        start_utc, _ = _local_day_range_utc(date_from)
        query = query.filter(Transcription.created_at >= start_utc)

    if date_to:
        _, end_utc = _local_day_range_utc(date_to)
        query = query.filter(Transcription.created_at < end_utc)

    if language and language.strip() and language.strip().lower() != "all":
        query = query.filter(Transcription.detected_language.ilike(f"%{language.strip()}%"))

    filtered_count = query.count()
    items = (
        query.order_by(Transcription.created_at.desc(), Transcription.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    total_count = db.query(func.count(Transcription.id)).scalar() or 0
    total_duration = float(db.query(func.coalesce(func.sum(Transcription.duration), 0.0)).scalar() or 0.0)

    today_start_utc, today_end_utc = _local_day_range_utc(date.today())
    today_count = (
        db.query(func.count(Transcription.id))
        .filter(
            Transcription.created_at >= today_start_utc,
            Transcription.created_at < today_end_utc,
        )
        .scalar()
        or 0
    )

    lang_rows = (
        db.query(Transcription.detected_language, func.count(Transcription.id))
        .group_by(Transcription.detected_language)
        .all()
    )
    language_breakdown: Dict[str, int] = {
        (lang or "unknown"): int(cnt) for lang, cnt in lang_rows
    }

    return TranscriptionListResponse(
        items=items,
        filtered_count=filtered_count,
        total_count=int(total_count),
        today_count=int(today_count),
        total_duration=round(total_duration, 2),
        language_breakdown=language_breakdown,
    )


def create_transcription(db: Session, payload: TranscriptionCreate) -> Transcription:
    """Create a new transcription record, deduplicating by session_id if provided."""
    if payload.session_id:
        existing = (
            db.query(Transcription)
            .filter(Transcription.session_id == payload.session_id)
            .first()
        )
        if existing:
            return existing

    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    record = Transcription(
        transcription_text=payload.transcription_text,
        detected_language=payload.detected_language,
        duration=round(payload.duration, 2),
        session_id=payload.session_id,
        created_at=now_utc,
        updated_at=now_utc,
    )
    try:
        db.add(record)
        db.commit()
        db.refresh(record)
        return record
    except Exception:
        db.rollback()
        raise


def get_transcription(db: Session, transcription_id: int) -> Optional[Transcription]:
    """Fetch a single transcription by ID."""
    return db.query(Transcription).filter(Transcription.id == transcription_id).first()


def update_transcription(
    db: Session, transcription_id: int, payload: TranscriptionUpdate
) -> Optional[Transcription]:
    """Update an existing transcription record."""
    record = get_transcription(db, transcription_id)
    if not record:
        return None

    if payload.transcription_text is not None:
        record.transcription_text = payload.transcription_text
    if payload.detected_language is not None:
        record.detected_language = payload.detected_language
    if payload.duration is not None:
        record.duration = round(payload.duration, 2)

    record.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)
    try:
        db.commit()
        db.refresh(record)
        return record
    except Exception:
        db.rollback()
        raise


def delete_transcription(db: Session, transcription_id: int) -> bool:
    """Delete a transcription record by ID. Returns True if deleted."""
    record = get_transcription(db, transcription_id)
    if not record:
        return False
    try:
        db.delete(record)
        db.commit()
        return True
    except Exception:
        db.rollback()
        raise
