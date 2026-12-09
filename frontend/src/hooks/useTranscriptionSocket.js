import { useCallback, useRef, useState } from 'react';
import { getWsTranscribeUrl } from '../api/client';

export function useTranscriptionSocket() {
  const wsRef = useRef(null);
  const intentionalCloseRef = useRef(false);
  const finalResolverRef = useRef(null);

  const [isConnected, setIsConnected] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [wsError, setWsError] = useState('');
  const [committedText, setCommittedText] = useState('');
  const [partialText, setPartialText] = useState('');
  const [fullText, setFullText] = useState('');
  const [detectedLanguage, setDetectedLanguage] = useState('unknown');
  const [duration, setDuration] = useState(0);

  const latestTranscriptRef = useRef({
    fullText: '',
    detectedLanguage: 'unknown',
    duration: 0,
  });

  const resetTranscript = useCallback(() => {
    setCommittedText('');
    setPartialText('');
    setFullText('');
    setDetectedLanguage('unknown');
    setDuration(0);
    setWsError('');
    setStatusMessage('');
    latestTranscriptRef.current = {
      fullText: '',
      detectedLanguage: 'unknown',
      duration: 0,
    };
  }, []);

  const connectAndStart = useCallback(({ sampleRate, language = 'auto' }) => {
    return new Promise((resolve, reject) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.close();
      }

      intentionalCloseRef.current = false;
      setWsError('');
      setStatusMessage('Connecting to transcription server...');

      const ws = new WebSocket(getWsTranscribeUrl());
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      let settled = false;

      ws.onopen = () => {
        setIsConnected(true);
        setStatusMessage('Preparing Whisper speech engine...');
      };

      ws.onmessage = (event) => {
        let data;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        if (data.type === 'status') {
          setStatusMessage(data.message || 'Loading speech model...');
        } else if (data.type === 'ready') {
          ws.send(JSON.stringify({ type: 'start', sampleRate, language }));
          setStatusMessage('Listening live...');
          if (!settled) {
            settled = true;
            resolve();
          }
        } else if (data.type === 'partial' || data.type === 'committed' || data.type === 'final') {
          const nextFull = data.full_text || '';
          const nextLang = data.detected_language || 'unknown';
          const nextDuration = Number(data.duration || 0);

          setCommittedText(data.committed_text || '');
          setPartialText(data.partial_text || '');
          setFullText(nextFull);
          setDetectedLanguage(nextLang);
          setDuration(nextDuration);

          latestTranscriptRef.current = {
            fullText: nextFull,
            detectedLanguage: nextLang,
            duration: nextDuration,
          };

          if (data.type === 'final' && finalResolverRef.current) {
            finalResolverRef.current(latestTranscriptRef.current);
            finalResolverRef.current = null;
          }
        } else if (data.type === 'error') {
          const errMsg = data.message || 'Server transcription error.';
          setWsError(errMsg);
          if (!settled) {
            settled = true;
            reject(new Error(errMsg));
          }
          if (finalResolverRef.current) {
            finalResolverRef.current(latestTranscriptRef.current);
            finalResolverRef.current = null;
          }
        }
      };

      ws.onerror = () => {
        const msg = 'WebSocket connection failed. Verify the backend server is running.';
        setWsError(msg);
        if (!settled) {
          settled = true;
          reject(new Error(msg));
        }
      };

      ws.onclose = (event) => {
        setIsConnected(false);
        if (!intentionalCloseRef.current && event.code !== 1000) {
          setWsError('WebSocket disconnected unexpectedly. Any transcribed text has been preserved.');
        }
        if (finalResolverRef.current) {
          finalResolverRef.current(latestTranscriptRef.current);
          finalResolverRef.current = null;
        }
      };
    });
  }, []);

  const sendAudioChunk = useCallback((arrayBuffer) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(arrayBuffer);
    }
  }, []);

  const stopAndFinalize = useCallback(async () => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return latestTranscriptRef.current;
    }

    setStatusMessage('Finalizing remaining audio...');
    intentionalCloseRef.current = true;

    const finalResult = await new Promise((resolve) => {
      const timeout = setTimeout(() => {
        finalResolverRef.current = null;
        resolve(latestTranscriptRef.current);
      }, 15000);

      finalResolverRef.current = (result) => {
        clearTimeout(timeout);
        resolve(result);
      };

      try {
        ws.send(JSON.stringify({ type: 'stop' }));
      } catch {
        clearTimeout(timeout);
        finalResolverRef.current = null;
        resolve(latestTranscriptRef.current);
      }
    });

    try {
      ws.close(1000, 'Recording stopped');
    } catch {
      // ignore close errors
    }
    wsRef.current = null;
    setIsConnected(false);
    setStatusMessage('');

    return finalResult;
  }, []);

  const abortConnection = useCallback(() => {
    intentionalCloseRef.current = true;
    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'Aborted');
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setIsConnected(false);
    setStatusMessage('');
  }, []);

  return {
    isConnected,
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
  };
}
