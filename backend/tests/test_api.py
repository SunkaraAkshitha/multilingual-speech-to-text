from datetime import date
import os
import tempfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import app


@pytest.fixture()
def client():
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    test_engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
    test_engine.dispose()
    os.remove(db_path)


def test_crud_search_date_filter_and_dedup(client: TestClient):
    # Create English, Hindi, and mixed Hindi-English transcriptions
    res1 = client.post(
        "/api/transcriptions",
        json={
            "transcription_text": "Hello, मेरा नाम Akshitha है and I am learning Python.",
            "detected_language": "hi+en (mixed)",
            "duration": 5.4,
            "session_id": "sess-001",
        },
    )
    assert res1.status_code == 201
    rec1 = res1.json()
    assert rec1["id"] > 0
    assert rec1["detected_language"] == "hi+en (mixed)"

    # Duplicate session_id should return existing record without creating a duplicate
    res_dup = client.post(
        "/api/transcriptions",
        json={
            "transcription_text": "Hello, मेरा नाम Akshitha है and I am learning Python.",
            "detected_language": "hi+en (mixed)",
            "duration": 5.4,
            "session_id": "sess-001",
        },
    )
    assert res_dup.status_code == 201
    assert res_dup.json()["id"] == rec1["id"]

    res2 = client.post(
        "/api/transcriptions",
        json={
            "transcription_text": "Good morning, testing real-time English speech recognition.",
            "detected_language": "en",
            "duration": 3.2,
            "session_id": "sess-002",
        },
    )
    assert res2.status_code == 201
    rec2 = res2.json()

    # List all + check counts
    list_res = client.get("/api/transcriptions")
    assert list_res.status_code == 200
    body = list_res.json()
    assert body["total_count"] == 2
    assert body["today_count"] == 2
    assert body["filtered_count"] == 2

    # Search Hindi/Mixed term
    search_res = client.get("/api/transcriptions", params={"search": "Akshitha"})
    assert search_res.status_code == 200
    assert search_res.json()["filtered_count"] == 1
    assert search_res.json()["items"][0]["id"] == rec1["id"]

    # Date filter today
    today_str = date.today().isoformat()
    date_res = client.get(
        "/api/transcriptions",
        params={"date_from": today_str, "date_to": today_str},
    )
    assert date_res.status_code == 200
    assert date_res.json()["filtered_count"] == 2

    # Get single
    get_res = client.get(f"/api/transcriptions/{rec2['id']}")
    assert get_res.status_code == 200
    assert get_res.json()["detected_language"] == "en"

    # Update
    put_res = client.put(
        f"/api/transcriptions/{rec2['id']}",
        json={"transcription_text": "Updated English speech transcript."},
    )
    assert put_res.status_code == 200
    assert put_res.json()["transcription_text"] == "Updated English speech transcript."

    # Validation: empty update rejected
    bad_put = client.put(
        f"/api/transcriptions/{rec2['id']}",
        json={"transcription_text": "   "},
    )
    assert bad_put.status_code == 422

    # Delete
    del_res = client.delete(f"/api/transcriptions/{rec2['id']}")
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True

    missing_res = client.get(f"/api/transcriptions/{rec2['id']}")
    assert missing_res.status_code == 404
