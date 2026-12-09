from fastapi.testclient import TestClient

from app.main import app
from app.services.whisper_service import whisper_service


def test_websocket_control_frames_and_disconnect(monkeypatch):
    monkeypatch.setattr(whisper_service, "preload", lambda: True)
    monkeypatch.setattr(type(whisper_service), "is_loaded", property(lambda self: True))

    with TestClient(app) as client:
        with client.websocket_connect("/ws/transcribe") as ws:
            ready = ws.receive_json()
            assert ready == {"type": "ready", "model_loaded": True}

            ws.send_json({"type": "ping"})
            assert ws.receive_json() == {"type": "pong"}

            ws.send_text("not-valid-json")
            err = ws.receive_json()
            assert err["type"] == "error"

            ws.send_json({"type": "start", "sampleRate": 48000, "language": "auto"})
            started = ws.receive_json()
            assert started == {"type": "session_started", "sampleRate": 48000}

            ws.send_json({"type": "stop"})
            final_msg = ws.receive_json()
            assert final_msg["type"] == "final"
            assert final_msg["full_text"] == ""

        health = client.get("/health").json()
        assert health["active_ws_connections"] == 0
