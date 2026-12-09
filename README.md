# LinguaScribe AI — Real-Time Multilingual Speech-to-Text

A full-stack Generative AI web application that converts live microphone speech into text in real time, supporting **English**, **Hindi**, and **mixed Hindi-English (Hinglish)** code-switched speech.

Built with **React + Vite**, **FastAPI + WebSockets**, **Faster-Whisper**, and **MySQL (SQLAlchemy ORM)**.

---

## Features

- **Real-Time Microphone Capture:** Uses Web Audio API `AudioWorklet` (with `ScriptProcessorNode` fallback), noise suppression, echo cancellation, and live input metering.
- **Chunked PCM Streaming over WebSockets:** Streams 16-bit signed PCM audio over `/ws/transcribe` instead of fragmented WebM containers.
- **Multilingual Speech Recognition:** Powered by `faster-whisper` with Silero VAD filtering, Hindi + English script detection (`hi+en (mixed)`), progressive partial hypotheses, silence-triggered utterance commits, and word-overlap deduplication.
- **SaaS Dashboard & History CRUD:**
  - Dashboard overview with total transcriptions, today's transcriptions, total duration, and backend/MySQL health status.
  - Full transcription history connected to MySQL (`GET`, `POST`, `PUT`, `DELETE`).
  - Search by text/language, filter by date range, view full text, edit, delete, and prevent duplicate saves via `session_id`.

---

## Project Structure

```text
speech-to-text/
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI app, CORS, lifespan, /health
│   │   ├── config.py                # Pydantic settings (.env)
│   │   ├── database.py              # SQLAlchemy engine & session management
│   │   ├── models.py                # MySQL 'transcriptions' ORM model
│   │   ├── schemas.py               # Pydantic request/response validation
│   │   ├── logging_config.py        # Structured logging
│   │   ├── routers/
│   │   │   ├── transcriptions.py    # REST CRUD endpoints (/api/transcriptions)
│   │   │   └── websocket.py         # WebSocket endpoint (/ws/transcribe)
│   │   └── services/
│   │       ├── audio_pipeline.py    # PCM16 decoding, resampling, VAD/silence & partial/final state
│   │       ├── whisper_service.py   # Thread-safe Faster-Whisper inference & mixed-language classifier
│   │       └── transcription_service.py
│   ├── tests/
│   ├── .env.example
│   ├── Dockerfile
│   ├── render.yaml
│   └── requirements.txt
├── frontend/
│   ├── public/pcm-processor.js      # AudioWorkletProcessor for PCM16 capture
│   ├── src/
│   │   ├── api/client.js
│   │   ├── hooks/
│   │   │   ├── useAudioRecorder.js
│   │   │   └── useTranscriptionSocket.js
│   │   ├── components/
│   │   └── App.jsx
│   ├── .env.example
│   ├── package.json
│   ├── vercel.json
│   └── vite.config.js
├── .gitignore
└── README.md
```

---

## Local Setup & Installation

### 1. MySQL Database Setup

Ensure MySQL 8.0+ is running locally and create the `speech_to_text_db` database:

```sql
CREATE DATABASE IF NOT EXISTS speech_to_text_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

> `utf8mb4` is required so Devanagari Hindi characters (`मेरा नाम`) store cleanly.
> The backend automatically creates the `transcriptions` table on startup via SQLAlchemy.

### 2. Backend Setup (FastAPI + Faster-Whisper)

```bash
cd speech-to-text/backend
python -m venv .venv

# Windows (PowerShell)
.\.venv\Scripts\Activate.ps1
# macOS / Linux
# source .venv/bin/activate

pip install -r requirements.txt
```

Create your local `.env` from `.env.example`:

```bash
cp .env.example .env
```

Edit `backend/.env` with your local MySQL credentials (`DB_USER`, `DB_PASSWORD`, `DB_NAME=speech_to_text_db`). Never commit `.env`.

Start the FastAPI server:

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Verify health: `http://localhost:8000/health`

> **Note:** On the first recording or `/api/model/warmup` call, Faster-Whisper downloads the configured model (`small` by default, ~480 MB) from Hugging Face and caches it locally.

### 3. Frontend Setup (React + Vite)

```bash
cd speech-to-text/frontend
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173` in Chrome or Edge and grant microphone permissions when prompted.

### 4. Running Automated Tests

```bash
cd speech-to-text/backend
.\.venv\Scripts\pytest.exe -v
```

---

## Near-Real-Time Audio Pipeline & Limitations

1. **Why raw PCM16 instead of WebM chunks:** Browser `MediaRecorder` only writes the WebM/EBML header in the first chunk; subsequent chunks cannot be decoded independently by Whisper. Capturing raw 16-bit PCM via `AudioWorklet` gives clean, frame-independent audio windows.
2. **Progressive partial vs. finalized segments:** Whisper is an encoder-decoder model rather than a streaming RNN-T transducer. During speech, the server runs fast `beam_size=1` partial passes every ~1.2s and displays them as highlighted partial text. When a natural pause (~1.1s silence) occurs or the 18s buffer limit is reached, a higher-accuracy `beam_size=3` pass commits the segment and clears the active window.
3. **Limitations:**
   - Partial words at the tail of an active utterance may shift slightly until sentence context completes.
   - Code-switched Hindi + English speech works significantly better with `WHISPER_MODEL_SIZE=small` or `medium` than `tiny`/`base`.
   - CPU-only inference introduces ~0.5–1.8s processing delay depending on CPU cores.

---

## Production Deployment Guide

### Frontend -> Vercel
1. Import the repository in Vercel and set **Root Directory** to `speech-to-text/frontend`.
2. Build Command: `npm run build`, Output Directory: `dist`.
3. Set Environment Variables in Vercel:
   - `VITE_API_BASE_URL=https://your-backend-domain.com`
   - `VITE_WS_BASE_URL=wss://your-backend-domain.com`

### Database -> Hosted MySQL (Aiven / Railway MySQL / PlanetScale)
1. Provision a MySQL 8 database named `speech_to_text_db` (`utf8mb4`).
2. Copy the connection URI (`mysql+pymysql://user:password@host:port/speech_to_text_db`).

### Backend -> Railway or Render (CPU/RAM Considerations)
- **Important Free-Tier Limitation:** Free tiers (such as Render Free with 512 MB RAM) **cannot reliably run Faster-Whisper `small` or `medium`** because `ctranslate2` + PyAV + model weights require ~1.0–1.8 GB RAM during inference, which triggers Out-Of-Memory (OOM) kills.
- **Recommended Production Option:**
  - Deploy `speech-to-text/backend` using the provided `Dockerfile` on **Railway** (2 GB+ RAM) or **Render Standard** (2 GB RAM, 1+ vCPU).
  - Alternatively, for low-memory evaluation instances (<1 GB RAM), set `WHISPER_MODEL_SIZE=tiny` (with reduced Hindi-English mixed accuracy).
- Required Backend Environment Variables:
  - `DATABASE_URL=mysql+pymysql://user:password@host:port/speech_to_text_db`
  - `CORS_ORIGINS=https://your-vercel-app.vercel.app`
  - `WHISPER_MODEL_SIZE=small`
  - `WHISPER_DEVICE=cpu`
  - `WHISPER_COMPUTE_TYPE=int8`
- Ensure your reverse proxy/platform supports WebSocket upgrades (`wss://`). Both Render and Railway support WebSockets natively on `/ws/transcribe`.
- 
## Architecture Overview

The application follows a client-server architecture.

- **Frontend:** React and Vite provide the user interface and microphone audio capture.
- **Backend:** FastAPI handles REST API requests and WebSocket audio streaming.
- **Speech Recognition:** Faster-Whisper processes multilingual audio.
- **Database:** MySQL stores transcription history using SQLAlchemy ORM.

## API Endpoints

- `GET /health` - Checks backend health.
- `GET /api/transcriptions` - Retrieves transcription history.
- `POST /api/transcriptions` - Saves a transcription.
- `PUT /api/transcriptions` - Updates a transcription.
- `DELETE /api/transcriptions` - Deletes a transcription.
- `WS /ws/transcribe` - Streams audio for live transcription.

