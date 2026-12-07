class StillVoiceAudioFrames extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.size = processorOptions.size;
    this.frame = new Float32Array(this.size);
    this.used = 0;
  }

  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (let i = 0; i < samples.length; i++) {
      this.frame[this.used++] = samples[i];
      if (this.used === this.size) {
        this.port.postMessage({ samples: this.frame, time: (currentFrame + i + 1) / sampleRate },
          [this.frame.buffer]);
        this.frame = new Float32Array(this.size);
        this.used = 0;
      }
    }
    return true;
  }
}

registerProcessor('stillvoice-audio-frames', StillVoiceAudioFrames);
