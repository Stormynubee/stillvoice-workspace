import { useCallback, useEffect, useRef, useState } from 'react';

export const meditation = [
  'Find a comfortable place to sit. Your eyes can stay open. Let your breathing find its usual rhythm.',
  'Notice the support of the chair or the floor. If a thought comes up, let it pass and return to what you feel beneath you.',
  'Bring your attention back to the room around you. When you are ready, return to your work.',
];
export const quietPoem = 'The rain gives every leaf a place to rest.\nThe water keeps the shape of open sky.\nLeave room beside the work you have begun.\nThe next small thing can wait until you try.';

export function useSound(volume) {
  const [selected, setSelected] = useState('silence');
  const [active, setActive] = useState(false);
  const [message, setMessage] = useState('');
  const playing = useRef({ context: null, gain: null, nodes: [], timers: [] });
  const level = useRef(volume);
  const stop = useCallback(() => {
    const sound = playing.current;
    sound.timers.forEach(clearTimeout);
    sound.nodes.forEach(node => { try { node.stop(); } catch { /* already stopped */ } });
    if (sound.context) void sound.context.close().catch(() => {});
    globalThis.speechSynthesis?.cancel();
    playing.current = { context: null, gain: null, nodes: [], timers: [] };
    setActive(false);
  }, []);
  useEffect(() => {
    level.current = volume;
    const sound = playing.current;
    if (sound.gain && sound.context) sound.gain.gain.setTargetAtTime(volume * .14, sound.context.currentTime, .08);
  }, [volume]);
  useEffect(() => stop, [stop]);
  function play(length) {
    stop();
    setMessage('');
    document.querySelectorAll('audio').forEach(element => element.pause());
    if (selected === 'silence' || selected === 'image') {
      setActive(true);
      return;
    }
    if (selected === 'meditation' || selected === 'poem') {
      if (!globalThis.speechSynthesis || !globalThis.SpeechSynthesisUtterance) {
        setMessage('Spoken audio is unavailable. The transcript is ready to read.');
        return;
      }
      const voices = globalThis.speechSynthesis.getVoices().filter(voice => voice.localService);
      if (voices.length === 0) {
        setMessage('An installed voice is needed for offline audio. The transcript is available.');
        return;
      }
      function speak(index) {
        const utterance = new SpeechSynthesisUtterance(selected === 'poem' ? quietPoem : meditation[index]);
        utterance.voice = voices.find(voice => voice.lang.toLowerCase().startsWith('en')) || voices[0];
        utterance.rate = .82;
        utterance.volume = level.current;
        globalThis.speechSynthesis.speak(utterance);
      }
      speak(0);
      if (selected === 'poem') {
        playing.current.timers.push(setTimeout(stop, 30_000));
        setActive(true);
        return;
      }
      playing.current.timers.push(
        setTimeout(() => speak(1), Math.max(16_000, length * 21_000)),
        setTimeout(() => speak(2), Math.max(41_000, length * 54_000 - 13_000)),
        setTimeout(stop, length * 60_000),
      );
      setActive(true);
      return;
    }
    try {
      const context = new AudioContext();
      const gain = context.createGain();
      gain.gain.value = 0;
      gain.connect(context.destination);
      const sound = { context, gain, nodes: [], timers: [] };
      playing.current = sound;
      if (selected === 'binaural') {
        const stereo = context.createChannelMerger(2);
        stereo.connect(gain);
        [200, 206].forEach((frequency, channel) => {
          const tone = context.createOscillator();
          tone.frequency.value = frequency;
          tone.connect(stereo, 0, channel);
          tone.start(); sound.nodes.push(tone);
        });
      } else {
        const samples = context.createBuffer(1, context.sampleRate * 5, context.sampleRate);
        const channel = samples.getChannelData(0);
        let last = 0;
        for (let i = 0; i < channel.length; i++) {
          last = (last + .023 * (Math.random() * 2 - 1)) / 1.025;
          channel[i] = last * 2.8;
        }
        const source = context.createBufferSource();
        source.buffer = samples;
        source.loop = true;
        const warmth = context.createBiquadFilter();
        warmth.type = 'lowpass';
        warmth.frequency.value = 560;
        source.connect(warmth).connect(gain);
        source.start(); sound.nodes.push(source);
      }
      gain.gain.setTargetAtTime(volume * .14, context.currentTime, .35);
      setActive(true);
      void context.resume().catch(() => { stop(); setMessage('Playback was blocked. Select Play to try again.'); });
    } catch {
      stop();
      setMessage('Audio playback is unavailable on this device.');
    }
  }
  return { selected, active, message, select: item => { stop(); setMessage(''); setSelected(item); }, play, stop };
}

export async function toWav(blob) {
  const decoder = new AudioContext();
  let audio;
  try {
    audio = await decoder.decodeAudioData(await blob.arrayBuffer());
  } finally {
    await decoder.close();
  }
  const offline = new OfflineAudioContext(1, Math.max(1, Math.floor(audio.duration * 16000)), 16000);
  const source = offline.createBufferSource();
  source.buffer = audio;
  source.connect(offline.destination);
  source.start();
  const data = (await offline.startRendering()).getChannelData(0);
  const buffer = new ArrayBuffer(44 + data.length * 2);
  const view = new DataView(buffer);
  const tag = (offset, label) => [...label].forEach((character, n) => view.setUint8(offset + n, character.charCodeAt(0)));
  tag(0, 'RIFF'); view.setUint32(4, buffer.byteLength - 8, true); tag(8, 'WAVE');
  tag(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, data[i])) * 32767), true);
  return buffer;
}

export function useDictation({ stopAudio, edit, getDraft, recorderActive, microphoneId, microphoneLease }) {
  const [active, setActive] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [message, setMessage] = useState('');
  const current = useRef({ epoch: 0, recorder: null, stream: null, engine: null, timer: null, target: null });
  const stop = useCallback(() => {
    const operation = current.current;
    clearTimeout(operation.timer);
    if (operation.recorder?.state === 'recording') operation.recorder.stop();
    operation.stream?.getTracks().forEach(track => track.stop());
    operation.engine?.stop();
    operation.releaseMic?.();
    operation.releaseMic = null;
    setActive(false);
  }, []);
  const discard = useCallback(() => {
    const operation = current.current;
    operation.epoch++;
    stop();
    operation.target = null;
    setTranscript('');
    setMessage('');
  }, [stop]);
  useEffect(() => () => { current.current.epoch++; stop(); }, [stop]);
  async function start() {
    if (recorderActive) { setMessage('Finish the recording before dictating.'); return; }
    if (!getDraft()) return;
    discard();
    const op = current.current;
    const releaseMic = microphoneLease.acquire('dictation');
    if (!releaseMic) {
      setMessage('Finish the current microphone activity before dictating.');
      return;
    }
    op.releaseMic = releaseMic;
    stopAudio();
    const epoch = op.epoch;
    const target = getDraft();
    op.target = { id: target.id, revision: target.revision, start: target.selectionStart, end: target.selectionEnd };
    const bridge = globalThis.stillvoiceDesktop;
    let captureStarted = false;
    try {
      if (bridge?.transcribe && await bridge.speechAvailable()) {
        if (epoch !== op.epoch) return;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: false, audio: microphoneId ? { deviceId: { exact: microphoneId } } : true,
        });
        if (epoch !== op.epoch) { stream.getTracks().forEach(track => track.stop()); return; }
        op.stream = stream;
        const recorder = new MediaRecorder(stream);
        op.recorder = recorder;
        const chunks = [];
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onstop = async () => {
          stream.getTracks().forEach(track => track.stop());
          releaseMic();
          if (epoch !== op.epoch) return;
          op.recorder = null; op.stream = null;
          setActive(false);
          setMessage('Transcribing on this PC…');
          try {
            const wav = await toWav(new Blob(chunks, { type: recorder.mimeType }));
            const result = await bridge.transcribe(wav);
            if (epoch !== op.epoch) return;
            setTranscript(result.text || '');
            setMessage(result.text ? 'Review the text before inserting it.' : 'No speech was recognized. Try a short phrase.');
          } catch {
            if (epoch === op.epoch) setMessage('Local dictation didn’t finish. Try a shorter recording or use another input.');
          }
        };
        recorder.start();
        captureStarted = true;
        op.timer = setTimeout(stop, 20_000);
        setActive(true); setMessage('Listening on this PC. Stop when you finish.');
        return;
      }
      const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
      if (!Recognition?.available) {
        setMessage('Offline dictation isn’t available in this browser. Use the Windows app or your phone keyboard.');
        return;
      }
      let language = 'en-IN';
      let status = await Recognition.available({ langs: [language], processLocally: true });
      if (status !== 'available') {
        language = 'en-US';
        status = await Recognition.available({ langs: [language], processLocally: true });
      }
      if (epoch !== op.epoch) return;
      if (status !== 'available') {
        setMessage('An offline speech language pack is needed here. Use the Windows app or your phone keyboard.');
        return;
      }
      const engine = new Recognition();
      engine.processLocally = true;
      engine.lang = language;
      engine.onstart = () => { if (epoch === op.epoch) setActive(true); };
      engine.onerror = () => { if (epoch === op.epoch) setMessage('The microphone could not recognize speech.'); };
      engine.onend = () => {
        releaseMic();
        if (epoch === op.epoch) { op.engine = null; setActive(false); }
      };
      engine.onresult = event => {
        if (epoch !== op.epoch) return;
        setTranscript(event.results[0][0].transcript);
        setMessage('Review the text before inserting it.');
      };
      op.engine = engine;
      engine.start();
      captureStarted = true;
      setMessage('Starting on-device dictation…');
    } catch (error) {
      if (epoch === op.epoch) {
        stop();
        setMessage(error.name === 'NotAllowedError' ? 'Microphone permission was declined.' : 'The microphone is unavailable.');
      }
    } finally {
      if (!captureStarted) releaseMic();
    }
  }
  function apply() {
    const original = current.current.target;
    const live = getDraft();
    if (!original || !live || live.id !== original.id || live.revision !== original.revision) {
      setMessage('The draft changed. Keep the transcript for copying or dictate again.');
      return false;
    }
    edit({ type: 'select', start: original.start, end: original.end });
    edit({ type: 'insert', text: transcript });
    discard();
    return true;
  }
  return { active, transcript, setTranscript, message, start, stop, apply, discard };
}
