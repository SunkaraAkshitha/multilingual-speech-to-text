import asyncio
import json
import logging
from typing import Optional, Set

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.services.audio_pipeline import RealTimeAudioSession
from app.services.whisper_service import whisper_service

logger = logging.getLogger(__name__)

router = APIRouter(tags=["WebSocket"])


class ConnectionManager:
    """Tracks active WebSocket transcription connections."""

    def __init__(self) -> None:
        self.active_connections: Set[WebSocket] = set()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.add(websocket)
        logger.info("WebSocket connected. Active connections=%d", len(self.active_connections))

    def disconnect(self, websocket: WebSocket) -> None:
        self.active_connections.discard(websocket)
        logger.info("WebSocket disconnected. Active connections=%d", len(self.active_connections))


manager = ConnectionManager()


@router.websocket("/ws/transcribe")
async def websocket_transcribe(websocket: WebSocket) -> None:
    """
    Real-time bidirectional speech-to-text WebSocket endpoint.

    Uses a decoupled background inference worker so the WebSocket receive loop
    never stalls waiting for Whisper inference while audio chunks stream in.
    """
    await manager.connect(websocket)
    session = RealTimeAudioSession()
    inference_task: Optional[asyncio.Task] = None
    send_lock = asyncio.Lock()

    async def safe_send_json(data: dict) -> None:
        async with send_lock:
            await websocket.send_json(data)

    async def run_inference_step(commit: bool) -> None:
        try:
            if commit:
                payload = await asyncio.to_thread(session.commit_active_sync, True)
            else:
                payload = await asyncio.to_thread(session.process_partial_sync)
            if payload is not None:
                await safe_send_json(payload)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Background inference step failed: %s", exc)
            try:
                await safe_send_json({"type": "error", "message": f"Transcription error: {exc}"})
            except Exception:
                pass

    try:
        if not whisper_service.is_loaded:
            await safe_send_json({"type": "status", "message": "Loading Whisper speech model..."})
            loaded = await asyncio.to_thread(whisper_service.preload)
            if not loaded:
                await safe_send_json({"type": "error", "message": "Failed to load Whisper model on server."})
                await websocket.close(code=1011)
                return

        await safe_send_json({"type": "ready", "model_loaded": True})

        while True:
            message = await websocket.receive()

            if message.get("type") == "websocket.disconnect":
                break

            text_data = message.get("text")
            if text_data is not None:
                try:
                    payload = json.loads(text_data)
                except json.JSONDecodeError:
                    await safe_send_json({"type": "error", "message": "Invalid JSON control frame."})
                    continue

                msg_type = payload.get("type")
                if msg_type == "start":
                    if inference_task and not inference_task.done():
                        inference_task.cancel()
                        try:
                            await inference_task
                        except asyncio.CancelledError:
                            pass
                    session = RealTimeAudioSession(
                        input_sample_rate=payload.get("sampleRate", 16000),
                        language=payload.get("language", "auto"),
                    )
                    await safe_send_json({"type": "session_started", "sampleRate": session.input_sample_rate})
                elif msg_type == "config":
                    session.set_config(
                        sample_rate=payload.get("sampleRate"),
                        language=payload.get("language"),
                    )
                elif msg_type == "ping":
                    await safe_send_json({"type": "pong"})
                elif msg_type == "stop":
                    if inference_task and not inference_task.done():
                        await inference_task
                    final_payload = await asyncio.to_thread(session.finalize_session_sync)
                    await safe_send_json(final_payload)
                else:
                    await safe_send_json({"type": "error", "message": f"Unknown control message type: {msg_type}"})
                continue

            binary_data = message.get("bytes")
            if binary_data is not None:
                session.append_pcm16_bytes(binary_data)

                if inference_task is None or inference_task.done():
                    if session.should_commit_utterance():
                        inference_task = asyncio.create_task(run_inference_step(commit=True))
                    elif session.should_transcribe_partial():
                        inference_task = asyncio.create_task(run_inference_step(commit=False))

    except WebSocketDisconnect:
        logger.info("Client closed WebSocket connection.")
    except Exception as exc:
        logger.exception("WebSocket transcription error: %s", exc)
        try:
            await safe_send_json({"type": "error", "message": f"Transcription error: {exc}"})
        except Exception:
            pass
    finally:
        if inference_task and not inference_task.done():
            inference_task.cancel()
        manager.disconnect(websocket)
