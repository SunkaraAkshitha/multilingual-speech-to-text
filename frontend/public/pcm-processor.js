/**
 * AudioWorkletProcessor that buffers raw Float32 mic samples, converts them
 * to signed 16-bit little-endian PCM frames, and posts transferable ArrayBuffers
 * plus RMS audio level to the main thread.
 */
class PCM16CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferSize = 2048;
    this.buffer = new Float32Array(this.bufferSize);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channelData = input[0];
    if (!channelData || channelData.length === 0) {
      return true;
    }

    for (let i = 0; i < channelData.length; i++) {
      this.buffer[this.offset++] = channelData[i];
      if (this.offset >= this.bufferSize) {
        this.flush();
      }
    }

    return true;
  }

  flush() {
    const pcm16 = new Int16Array(this.offset);
    let sumSquares = 0;

    for (let i = 0; i < this.offset; i++) {
      const clamped = Math.max(-1, Math.min(1, this.buffer[i]));
      sumSquares += clamped * clamped;
      pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }

    const rms = Math.sqrt(sumSquares / this.offset);
    this.port.postMessage(
      { pcmBuffer: pcm16.buffer, rms },
      [pcm16.buffer]
    );
    this.offset = 0;
  }
}

registerProcessor('pcm16-capture-processor', PCM16CaptureProcessor);
