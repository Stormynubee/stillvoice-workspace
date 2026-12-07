import workletUrl from './audio-frame-worklet.js?url&no-inline';

const FRAME_SAMPLES = 512;
const SAMPLE_RATE = 16_000;

export function supportsAudioFrames() {
  return Boolean(globalThis.AudioContext && globalThis.AudioWorkletNode);
}

export async function startAudioFrames(stream, receive, signal) {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
  let source;
  let worklet;
  function close() {
    signal.removeEventListener('abort', close);
    if (worklet) {
      worklet.port.onmessage = null;
      worklet.port.close();
      worklet.disconnect();
    }
    source?.disconnect();
    if (context.state !== 'closed') void context.close().catch(() => {});
  }
  signal.addEventListener('abort', close, { once: true });
  try {
    signal.throwIfAborted();
    if (context.sampleRate !== SAMPLE_RATE) throw new Error('The capture device could not use 16 kHz audio.');
    await context.audioWorklet.addModule(workletUrl);
    signal.throwIfAborted();
    source = context.createMediaStreamSource(stream);
    worklet = new AudioWorkletNode(context, 'stillvoice-audio-frames', {
      channelCount: 1, channelCountMode: 'explicit', processorOptions: { size: FRAME_SAMPLES },
    });
    worklet.port.onmessage = ({ data }) => {
      // Never dispatch a gesture from buffered audio after a UI hitch.
      if (!signal.aborted && context.currentTime - data.time < 0.16) receive(data.samples, data.time * 1000);
    };
    source.connect(worklet);
    // Keeping its silent output connected allows Chromium to process the inputs.
    worklet.connect(context.destination);
    await context.resume();
    signal.throwIfAborted();
    return close;
  } catch (error) {
    close();
    throw error;
  }
}
