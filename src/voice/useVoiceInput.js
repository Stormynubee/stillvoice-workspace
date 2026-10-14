import { useCallback, useEffect, useRef, useState } from 'react';
import { voiceCommand } from '../core/voice-commands.mjs';
import { toWav } from '../media.js';
import { startAudioFrames, supportsAudioFrames } from './audio-capture.js';
import { createCommandEndpoint } from './command-endpoint.mjs';
import { calibrateVocalGesture, createVocalGesture, describeVocalFrame } from './vocal-gestures.mjs';

const CLIP_MS = 5200;
const CALIBRATION_MS = 12000;
const VOCAL_ARM_MS = 90_000;

function releaseCapture(operation) {
  clearTimeout(operation.timer);
  operation.frames.abort();
  operation.endpoint?.abort();
  operation.stream?.getTracks().forEach(track => track.stop());
  operation.stream = null;
  operation.releaseMic();
}

export function useVoiceInput(options) {
  const latest = useRef(options);
  latest.current = options;
  const pending = useRef(null);
  const [stage, setStage] = useState('idle');
  const [message, setMessage] = useState('');
  const [available, setAvailable] = useState(false);
  const [wakeAvailable, setWakeAvailable] = useState(false);
  const [vocalProfile, setVocalProfile] = useState(null);
  const profile = vocalProfile?.deviceId === options.microphoneId ? vocalProfile : null;
  const bridge = globalThis.stillvoiceDesktop;

  useEffect(() => {
    let mounted = true;
    bridge?.voiceAvailable?.().then(value => {
      if (mounted) setAvailable(value);
    }).catch(() => {});
    bridge?.wakeAvailable?.().then(value => {
      if (mounted) setWakeAvailable(value);
    }).catch(() => {});
    return () => { mounted = false; };
  }, [bridge]);

  const end = useCallback((message) => {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    if (current.sessionId !== null) latest.current.router.cancel(current.sessionId);
    if (current.recorder?.state === 'recording') current.recorder.stop();
    releaseCapture(current);
    if (current.recognizing || current.preparing) void bridge.voiceCancel().catch(() => {});
    if (current.wakeId !== undefined) void bridge.wakeStop(current.wakeId).catch(() => {});
    setStage('idle');
    setMessage(message);
  }, [bridge]);
  const cancel = useCallback(() => end('Voice capture cancelled.'), [end]);

  useEffect(() => {
    function onHidden() { if (document.hidden) cancel(); }
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', onHidden);
    const stopSuspension = bridge?.onVoiceSuspended?.(cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', onHidden);
      stopSuspension?.();
      cancel();
    };
  }, [bridge, cancel, options.scope, options.microphoneId]);

  function submit(operation) {
    if (pending.current !== operation || operation?.recorder?.state !== 'recording') return;
    clearTimeout(operation.timer);
    operation.endpoint?.abort();
    operation.recorder.stop();
    setStage('processing');
    setMessage('Recognizing the command on this device…');
  }

  function startCommand(operation) {
    if (operation.selectionIsCurrent && (!operation.selectionIsCurrent() || !latest.current.canHear())) { cancel(); return; }
    operation.frames.abort();
    clearTimeout(operation.timer);
    operation.sessionId = latest.current.router.begin('voice');
    if (operation.sessionId === null) { cancel(); return; }
    const stream = operation.stream;
    const recorder = new MediaRecorder(stream);
    operation.recorder = recorder;
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => end('Voice capture was interrupted.');
    recorder.onstop = async () => {
      releaseCapture(operation);
      if (pending.current !== operation) return;
      try {
        if (!chunks.length) {
          setMessage('No audio was captured. Try a short command.');
          return;
        }
        const wave = await toWav(new Blob(chunks, { type: recorder.mimeType }));
        if (pending.current !== operation) return;
        operation.recognizing = true;
        const result = await bridge.voiceRecognize(wave);
        if (pending.current !== operation) return;
        const action = voiceCommand(result.text);
        if (operation.selectionIsCurrent && (!operation.selectionIsCurrent() || !latest.current.canHear())) {
          setMessage('The workspace changed. Show numbers again.');
          return;
        }
        if (operation.selectionIsCurrent && !['select-number', 'hide-numbers'].includes(action?.kind)) {
          setMessage('Say “choose number” and a displayed number, or “hide numbers”.');
          return;
        }
        if (!action) {
          setMessage('Command not recognized. Try “Open Write” or “Start a 25-minute focus timer.”');
          return;
        }
        const outcome = latest.current.router.commit({
          ...action, source: 'voice', sessionId: operation.sessionId, sequence: 1, final: true,
        });
        setMessage(outcome.ok ? outcome.result : 'The workspace changed. Try the command again.');
      } catch (error) {
        if (pending.current === operation) {
          const timeout = String(error?.message).includes('took too long');
          setMessage(timeout ? 'The local voice model timed out. Try again.' : 'Local voice recognition was interrupted. Try again.');
        }
      } finally {
        if (pending.current === operation) {
          pending.current = null;
          latest.current.router.cancel(operation.sessionId);
          setStage('idle');
        }
      }
    };
    recorder.start();
    operation.timer = setTimeout(() => submit(operation), CLIP_MS);
    if (supportsAudioFrames()) {
      const endpoint = createCommandEndpoint();
      operation.endpoint = new AbortController();
      void startAudioFrames(stream, (samples, time) => {
        if (pending.current !== operation || !endpoint.push(samples, time)) return;
        if (latest.current.canHear()) submit(operation);
        else cancel();
      }, operation.endpoint.signal).catch(() => {
        // The recorder and Send button remain available if the worklet cannot start.
      });
    }
    setStage('listening');
    setMessage(operation.selectionIsCurrent ? 'Listening for a number. Say “choose number” and a displayed number.'
      : 'Listening on this device. Say a short command or select Send voice command to finish.');
  }

  async function listenForHum(operation, calibrating) {
    const ambient = [];
    let detector = calibrating ? null : createVocalGesture(profile);
    if (calibrating) {
      setStage('calibrating');
      setMessage('Stay quiet for one second while StillVoice measures the room.');
    } else {
      setStage('armed');
      setMessage('Vocal activation is on. Hum twice briefly with a pause between.');
    }
    operation.timer = setTimeout(() => end(calibrating
      ? 'Calibration timed out. Try two short, steady hums with a pause between.'
      : 'Vocal activation timed out. Turn it on again when you are ready.'), calibrating ? CALIBRATION_MS : VOCAL_ARM_MS);

    await startAudioFrames(operation.stream, (samples, time) => {
      if (pending.current !== operation) return;
      if (!latest.current.canHear()) {
        end('Vocal activation paused while playback or private input is active.');
        return;
      }
      const frame = describeVocalFrame(samples);
      if (!detector) {
        ambient.push(frame.rms);
        if (ambient.length === 31) {
          const sorted = [...ambient].sort((a, b) => a - b);
          detector = createVocalGesture({ floor: Math.max(0.018, 4 * sorted[23]) });
          setMessage('Hum twice briefly at the same pitch, with a pause between.');
        }
        return;
      }
      const gesture = detector.push(frame, time);
      if (!gesture) return;
      if (calibrating) {
        const measured = calibrateVocalGesture(ambient, gesture);
        if (measured) setVocalProfile({ ...measured, deviceId: options.microphoneId });
        end(measured
          ? 'Calibration saved for this session. Turn on Vocal activation to try it.'
          : 'The hum was too close to the room noise. Try calibrating in a quieter room.');
      } else {
        try { startCommand(operation); }
        catch { end('The command microphone could not start. Try again.'); }
      }
    }, operation.frames.signal);
  }

  async function listenForWake(operation) {
    const queue = [];
    let block = new Float32Array(2048);
    let used = 0;
    let lastSample = null;
    let sending = false;
    setStage('armed');
    setMessage('Listening for “Hey StillVoice”. Wait for the listening prompt, then say a command.');
    operation.timer = setTimeout(() => end('Wake phrase timed out. Turn it on again when you are ready.'), VOCAL_ARM_MS);

    async function feed() {
      if (sending) return;
      sending = true;
      try {
        while (pending.current === operation && !operation.frames.signal.aborted && queue.length) {
          const detected = await bridge.wakeFeed(operation.wakeId, queue.shift().buffer);
          if (pending.current !== operation || operation.frames.signal.aborted || !detected) continue;
          if (!latest.current.canHear()) {
            end('Wake phrase listening paused for playback or private input.');
            return;
          }
          operation.wakeId = undefined;
          startCommand(operation);
        }
      } catch {
        if (pending.current === operation) end('Wake phrase listening was interrupted. Turn it on to try again.');
      } finally {
        sending = false;
      }
    }

    await startAudioFrames(operation.stream, (samples, time) => {
      if (pending.current !== operation) return;
      if (!latest.current.canHear()) {
        end('Wake phrase listening paused while playback or private input is active.');
        return;
      }
      if (queue.length >= 8 || (lastSample !== null && time - lastSample > 96)) {
        end('Continuous audio was interrupted. Turn on the wake phrase again when you are ready.');
        return;
      }
      lastSample = time;
      block.set(samples, used);
      used += samples.length;
      if (used === block.length) {
        queue.push(block);
        block = new Float32Array(2048);
        used = 0;
        void feed();
      }
    }, operation.frames.signal);
  }

  async function startMode(mode, selectionIsCurrent) {
    if (!available || pending.current || (mode === 'hum' && !profile) || (mode === 'wake' && !wakeAvailable)) return;
    if (selectionIsCurrent && (!selectionIsCurrent() || !latest.current.canHear())) return;
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder ||
        (mode !== 'command' && !supportsAudioFrames())) {
      setMessage('This audio input is unavailable on this device.');
      return;
    }
    if (!latest.current.canStart()) {
      setMessage('Finish dictation or recording before using voice input.');
      return;
    }
    const releaseMic = latest.current.microphoneLease.acquire('voice');
    if (!releaseMic) {
      setMessage('Finish the current microphone activity before using voice input.');
      return;
    }
    const operation = { sessionId: null, releaseMic, frames: new AbortController(), selectionIsCurrent };
    pending.current = operation;
    latest.current.beforeCapture();
    setStage('requesting');
    const audio = { echoCancellation: true };
    if (options.microphoneId) audio.deviceId = { exact: options.microphoneId };
    if (mode === 'calibrate' || mode === 'hum') {
      audio.noiseSuppression = false;
      audio.autoGainControl = false;
    }
    try {
      if (mode !== 'calibrate') {
        setMessage('Preparing the local voice model…');
        operation.preparing = true;
        await bridge.voicePrepare();
        operation.preparing = false;
        if (pending.current !== operation) return;
      }
      if (selectionIsCurrent && (!selectionIsCurrent() || !latest.current.canHear())) { cancel(); return; }
      if (mode === 'wake') {
        setMessage('Preparing the local wake phrase…');
        const id = await bridge.wakeStart();
        if (pending.current !== operation) {
          await bridge.wakeStop(id);
          return;
        }
        operation.wakeId = id;
      }
      setMessage('Opening microphone…');
      const stream = await navigator.mediaDevices.getUserMedia({ video: false, audio });
      if (pending.current !== operation) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      operation.stream = stream;
      stream.getAudioTracks().forEach(track => track.addEventListener('ended', cancel, { once: true }));
      if (mode === 'command') startCommand(operation);
      else if (mode === 'wake') await listenForWake(operation);
      else await listenForHum(operation, mode === 'calibrate');
    } catch (error) {
      if (pending.current === operation) {
        if (operation.preparing) {
          end(String(error?.message).includes('took too long')
            ? 'The local voice model took too long to start. Try again.'
            : 'The local voice model could not start. Try again.');
        } else {
          end(error.name === 'NotAllowedError' ? 'Microphone permission was denied.' : 'The microphone could not be opened.');
        }
      }
    }
  }

  return {
    available, stage, message, start: () => startMode('command'), submit: () => submit(pending.current), cancel,
    startSelection: isCurrent => startMode('command', isCurrent),
    canUseVocal: available && supportsAudioFrames(), vocalReady: Boolean(profile),
    canUseWake: available && wakeAvailable && supportsAudioFrames(), armWake: () => startMode('wake'),
    calibrateVocal: () => startMode('calibrate'), armVocal: () => startMode('hum'),
    busy: stage !== 'idle',
    listening: stage === 'listening',
    micOn: ['listening', 'armed', 'calibrating'].includes(stage),
  };
}
