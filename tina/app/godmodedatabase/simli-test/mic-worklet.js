class TinaMicrophoneProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(Math.round(sampleRate / 10));
    this.used = 0;
    this.port.onmessage = () => {
      this.flush();
      this.port.postMessage('flushed');
    };
  }

  flush() {
    if (this.used) {
      const chunk = this.buffer.slice(0, this.used);
      this.port.postMessage(chunk, [chunk.buffer]);
      this.used = 0;
    }
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) for (const sample of channel) {
      this.buffer[this.used++] = sample;
      if (this.used === this.buffer.length) this.flush();
    }
    return true;
  }
}

registerProcessor('tina-portrait-mic', TinaMicrophoneProcessor);
