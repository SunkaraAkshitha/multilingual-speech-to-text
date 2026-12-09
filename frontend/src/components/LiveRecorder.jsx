import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Globe2,
  Mic,
  Save,
  Square,
  Trash2,
} from 'lucide-react';
import { createTranscription } from '../api/client';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import { useTranscriptionSocket } from '../hooks/useTranscriptionSocket';

function formatTimer(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function LiveRecorder({ onSaved }) {
  const [recordingState, setRecordingState] = useState('idle'); // idle | connecting | recording | finalizing | saved
  const [languageMode, setLanguageMode] = useState('auto');
  const [autoSave, setAutoSave] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const sessionIdRef = useRef(null);
  const timerRef = useRef(null);

  const { audioLevel, startCapture, stopCapture } = useAudioRecorder();
  const {
    statusMessage,
    wsError,
    committedText,
    partialText,
    fullText,
    detectedLanguage,
    duration,
    resetTranscript,
    connectAndStart,
    sendAudioChunk,
    stopAndFinalize,
    abortConnection,
  } = useTranscriptionSocket();

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      stopCapture();
      abortConnection();
    };
  }, [stopCapture, abortConnection]);

  const persistTranscript = async (textToSave, langToSave, durationToSave) => {
    const cleaned = (textToSave || '').trim();
    if (!cleaned) {
      setInfoMsg('Recording stopped. No speech was detected to save.');
      return;
    }

    setIsSaving(true);
    setErrorMsg('');
    try {
      await createTranscription({
        transcription_text: cleaned,
        detected_language: langToSave || 'unknown',
        duration: durationToSave || elapsedSec,
        session_id: sessionIdRef.current,
      });
      setRecordingState('saved');
      setInfoMsg('Transcription saved to MySQL database.');
      if (onSaved) onSaved();
    } catch (err) {
      setErrorMsg(`Failed to save transcription: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleStart = async () => {
    setErrorMsg('');
    setInfoMsg('');
    resetTranscript();
    setElapsedSec(0);
    sessionIdRef.current =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    setRecordingState('connecting');

    try {
      const { sampleRate } = await startCapture((pcmBuffer) => {
        sendAudioChunk(pcmBuffer);
      });

      await connectAndStart({ sampleRate, language: languageMode });

      setRecordingState('recording');
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      await stopCapture();
      abortConnection();
      setRecordingState('idle');
      setErrorMsg(err.message || 'Unable to start recording.');
    }
  };

  const handleStop = async () => {
    if (recordingState !== 'recording' && recordingState !== 'connecting') return;

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    setRecordingState('finalizing');
    await stopCapture();

    const finalResult = await stopAndFinalize();
    const finalText = (finalResult?.fullText || fullText || '').trim();
    const finalLang = finalResult?.detectedLanguage || detectedLanguage;
    const finalDuration = finalResult?.duration || elapsedSec;

    if (autoSave && finalText) {
      await persistTranscript(finalText, finalLang, finalDuration);
    } else {
      setRecordingState('idle');
      if (!finalText) {
        setInfoMsg('No spoken words detected during this session.');
      }
    }
  };

  const handleManualSave = async () => {
    await persistTranscript(fullText, detectedLanguage, duration || elapsedSec);
  };

  const handleCopy = async () => {
    if (!fullText) return;
    await navigator.clipboard.writeText(fullText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleClear = () => {
    resetTranscript();
    setElapsedSec(0);
    setErrorMsg('');
    setInfoMsg('');
    setRecordingState('idle');
  };

  const isBusy = recordingState === 'connecting' || recordingState === 'finalizing';
  const isRecording = recordingState === 'recording';

  return (
    <section className="card">
      <div className="card-header">
        <div className="card-title">
          <Mic size={19} style={{ color: 'var(--accent)' }} />
          <span>Live Multilingual Microphone Studio</span>
        </div>

        <div className="control-group">
          <span
            className={`status-pill ${
              isRecording
                ? 'status-recording'
                : isBusy
                ? 'status-connecting'
                : recordingState === 'saved'
                ? 'status-saved'
                : 'status-idle'
            }`}
          >
            {isRecording && <span className="pulse-dot" />}
            {recordingState === 'idle' && 'Ready'}
            {recordingState === 'connecting' && (statusMessage || 'Connecting...')}
            {recordingState === 'recording' && `Recording • ${formatTimer(elapsedSec)}`}
            {recordingState === 'finalizing' && (statusMessage || 'Finalizing...')}
            {recordingState === 'saved' && 'Saved'}
          </span>

          {detectedLanguage !== 'unknown' && (
            <span className="lang-badge">Detected: {detectedLanguage}</span>
          )}
        </div>
      </div>

      <div className="card-body">
        {(errorMsg || wsError) && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{errorMsg || wsError}</span>
          </div>
        )}

        {infoMsg && (
          <div className="alert alert-success">
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <span>{infoMsg}</span>
          </div>
        )}

        <div className="recorder-controls">
          <div className="control-group">
            <button
              className="btn btn-primary"
              onClick={handleStart}
              disabled={isRecording || isBusy}
            >
              <Mic size={17} />
              <span>Start Recording</span>
            </button>

            <button
              className="btn btn-danger"
              onClick={handleStop}
              disabled={!isRecording && recordingState !== 'connecting'}
            >
              <Square size={16} />
              <span>Stop Recording</span>
            </button>

            <button
              className="btn btn-success"
              onClick={handleManualSave}
              disabled={isRecording || isBusy || isSaving || !fullText.trim()}
            >
              <Save size={16} />
              <span>{isSaving ? 'Saving...' : 'Save to History'}</span>
            </button>
          </div>

          <div className="control-group">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              <Globe2 size={16} />
              <select
                className="select-input"
                value={languageMode}
                onChange={(e) => setLanguageMode(e.target.value)}
                disabled={isRecording || isBusy}
                aria-label="Speech recognition language"
              >
                <option value="auto">Auto / Mixed (Hindi + English)</option>
                <option value="en">English (en)</option>
                <option value="hi">Hindi (hi)</option>
              </select>
            </label>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.85rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={autoSave}
                onChange={(e) => setAutoSave(e.target.checked)}
              />
              <span>Auto-save on stop</span>
            </label>
          </div>
        </div>

        <div className="meter-bar-wrap">
          <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', minWidth: 82 }}>
            Mic Input
          </span>
          <div className="meter-track">
            <div className="meter-fill" style={{ width: `${audioLevel}%` }} />
          </div>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', minWidth: 36, textAlign: 'right' }}>
            {audioLevel}%
          </span>
        </div>

        <div className="transcript-box" aria-live="polite">
          {!committedText && !partialText ? (
            <div className="transcript-placeholder">
              Click <strong>Start Recording</strong> and speak naturally in English, Hindi, or mixed Hinglish
              (for example: <em>"Hello, मेरा नाम Akshitha है and I am learning Python."</em>).
              Recognized words will appear progressively here.
            </div>
          ) : (
            <div>
              <span>{committedText}</span>
              {committedText && partialText ? ' ' : ''}
              {partialText && <span className="partial-span">{partialText}</span>}
            </div>
          )}
        </div>

        <div className="recorder-footer">
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            {partialText
              ? 'Processing live utterance window (highlighted text refines on pause)...'
              : isRecording
              ? 'Streaming 16-bit PCM audio chunks over WebSocket...'
              : 'Finalized segments are committed on natural pauses or when recording stops.'}
          </div>

          <div className="control-group">
            <button
              className="btn btn-secondary"
              onClick={handleCopy}
              disabled={!fullText.trim()}
            >
              <Copy size={15} />
              <span>{copied ? 'Copied!' : 'Copy Text'}</span>
            </button>
            <button
              className="btn btn-secondary"
              onClick={handleClear}
              disabled={isRecording || isBusy || !fullText.trim()}
            >
              <Trash2 size={15} />
              <span>Clear</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
