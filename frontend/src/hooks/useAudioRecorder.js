import { useCallback, useRef, useState } from 'react';

export function useAudioRecorder() {
  const [audioLevel, setAudioLevel] = useState(0);
  const streamRef = useRef(null);
  const audioContextRef = useRef(null);
  const nodeRef = useRef(null);
  const sourceRef = useRef(null);
  const gainRef = useRef(null);

  const stopCapture = useCallback(async () => {
    try {
      if (nodeRef.current) {
        nodeRef.current.disconnect();
        if (nodeRef.current.port) {
          nodeRef.current.port.onmessage = null;
        }
        nodeRef.current.onaudioprocess = null;
        nodeRef.current = null;
      }
      if (sourceRef.current) {
        sourceRef.current.disconnect();
        sourceRef.current = null;
      }
      if (gainRef.current) {
        gainRef.current.disconnect();
        gainRef.current = null;
      }
      if (audioContextRef.current) {
        if (audioContextRef.current.state !== 'closed') {
          await audioContextRef.current.close();
        }
        audioContextRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    } finally {
      setAudioLevel(0);
    }
  }, []);

  const startCapture = useCallback(async (onPcmChunk) => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access is not supported in this browser or requires HTTPS / localhost.');
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        throw new Error('Microphone permission denied. Please allow microphone access in your browser settings.');
      }
      if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        throw new Error('No microphone detected. Please connect a microphone and try again.');
      }
      throw new Error(`Unable to access microphone: ${err.message}`);
    }

    streamRef.current = stream;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioContext = new AudioCtx({ sampleRate: 16000 });
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }
    audioContextRef.current = audioContext;

    const source = audioContext.createMediaStreamSource(stream);
    sourceRef.current = source;

    // Silent sink keeps Chrome's audio graph active without speaker feedback
    const silentGain = audioContext.createGain();
    silentGain.gain.value = 0;
    gainRef.current = silentGain;

    if (audioContext.audioWorklet) {
      try {
        await audioContext.audioWorklet.addModule('/pcm-processor.js');
        const workletNode = new AudioWorkletNode(audioContext, 'pcm16-capture-processor');
        workletNode.port.onmessage = (event) => {
          const { pcmBuffer, rms } = event.data;
          setAudioLevel(Math.min(100, Math.round(rms * 420)));
          if (pcmBuffer && onPcmChunk) {
            onPcmChunk(pcmBuffer);
          }
        };
        source.connect(workletNode);
        workletNode.connect(silentGain);
        silentGain.connect(audioContext.destination);
        nodeRef.current = workletNode;
        return { sampleRate: audioContext.sampleRate };
      } catch (workletErr) {
        console.warn('AudioWorklet unavailable, falling back to ScriptProcessorNode:', workletErr);
      }
    }

    // Fallback for browsers without AudioWorklet
    const scriptNode = audioContext.createScriptProcessor(2048, 1, 1);
    scriptNode.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const pcm16 = new Int16Array(input.length);
      let sumSquares = 0;
      for (let i = 0; i < input.length; i++) {
        const clamped = Math.max(-1, Math.min(1, input[i]));
        sumSquares += clamped * clamped;
        pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      }
      const rms = Math.sqrt(sumSquares / input.length);
      setAudioLevel(Math.min(100, Math.round(rms * 420)));
      if (onPcmChunk) {
        onPcmChunk(pcm16.buffer);
      }
    };
    source.connect(scriptNode);
    scriptNode.connect(silentGain);
    silentGain.connect(audioContext.destination);
    nodeRef.current = scriptNode;

    return { sampleRate: audioContext.sampleRate };
  }, []);

  return {
    audioLevel,
    startCapture,
    stopCapture,
  };
}
