import { useEffect, useRef, useState } from 'react';

function frameOf(video) {
  if (!video?.videoWidth) return null;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  canvas.width = 640;
  canvas.height = 480;
  context.drawImage(video, 0, 0, 640, 480);
  const pixels = context.getImageData(0, 0, 640, 480).data;
  return { width: 640, height: 480, data: pixels.buffer.slice(pixels.byteOffset, pixels.byteOffset + pixels.byteLength) };
}

function portraitOf(video, face) {
  if (!video?.videoWidth || !face) return '';
  const canvas = document.createElement('canvas');
  canvas.width = 180;
  canvas.height = 220;
  const context = canvas.getContext('2d');
  const padX = face.w * 0.25;
  const padY = face.h * 0.35;
  const x = Math.max(0, (face.x - padX) * video.videoWidth);
  const y = Math.max(0, (face.y - padY) * video.videoHeight);
  const width = Math.min(video.videoWidth - x, (face.w + padX * 2) * video.videoWidth);
  const height = Math.min(video.videoHeight - y, (face.h + padY * 2) * video.videoHeight);
  context.drawImage(video, x, y, width, height, 0, 0, 180, 220);
  return canvas.toDataURL('image/jpeg', 0.86);
}

function spokenName(text) {
  const clean = String(text ?? '').replace(/[.?!]/g, '').replace(/\s+/g, ' ').trim();
  const named = /^(?:my name is|i am|i'm|this is)\s+(.+)$/i.exec(clean);
  return (named?.[1] ?? clean).slice(0, 80);
}

function say(name) {
  const synthesis = globalThis.speechSynthesis;
  if (!name || !synthesis) return;
  synthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(`This is ${name}.`);
  utterance.lang = 'en-IN';
  synthesis.speak(utterance);
}

function drawMesh(canvas, video, face) {
  const context = canvas.getContext('2d');
  const width = video.clientWidth;
  const height = video.clientHeight;
  const density = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  context.setTransform(density, 0, 0, density, 0, 0);
  context.clearRect(0, 0, width, height);
  if (!face) return;
  const point = (x, y) => [x * width, y * height];
  context.strokeStyle = 'rgba(193, 239, 205, 0.92)';
  context.lineWidth = 2;
  context.beginPath();
  context.ellipse((face.x + face.w / 2) * width, (face.y + face.h / 2) * height, Math.max(8, face.w * width / 2), Math.max(8, face.h * height / 2), 0, 0, Math.PI * 2);
  context.stroke();
  const links = [[0, 1], [0, 2], [1, 2], [2, 3], [2, 4], [3, 4]];
  context.beginPath();
  for (const [from, to] of links) {
    const start = face.points?.[from];
    const end = face.points?.[to];
    if (!start || !end) continue;
    const a = point(start[0], start[1]);
    const b = point(end[0], end[1]);
    context.moveTo(a[0], a[1]);
    context.lineTo(b[0], b[1]);
  }
  context.stroke();
  context.fillStyle = '#f7f4ef';
  for (const landmark of face.points ?? []) {
    const dot = point(landmark[0], landmark[1]);
    context.beginPath();
    context.arc(dot[0], dot[1], 3, 0, Math.PI * 2);
    context.fill();
  }
}

export function FaceGreeting() {
  const desktop = globalThis.stillvoiceDesktop;
  const video = useRef(null);
  const mesh = useRef(null);
  const spoken = useRef('');
  const busy = useRef(false);
  const hearing = useRef(null);
  const [ready, setReady] = useState(false);
  const [label, setLabel] = useState('Looking for one face.');
  const [named, setNamed] = useState(false);
  const [face, setFace] = useState(null);
  const [listening, setListening] = useState(false);
  const [typed, setTyped] = useState('');
  const [people, setPeople] = useState([]);
  const [devices, setDevices] = useState([]);
  const [sourceId, setSourceId] = useState('');
  const [step, setStep] = useState('idle');
  const captured = useRef(null);
  const stepNow = useRef('idle');

  useEffect(() => {
    let stream;
    let active = true;
    const videoConstraints = { width: 640, height: 480 };
    if (sourceId) videoConstraints.deviceId = { exact: sourceId };
    else videoConstraints.facingMode = 'user';
    navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false }).then(async next => {
      if (!active) { next.getTracks().forEach(track => track.stop()); return; }
      stream = next;
      video.current.srcObject = next;
      await video.current.play();
      const listed = await navigator.mediaDevices.enumerateDevices();
      if (!active) return;
      setDevices(listed.filter(device => device.kind === 'videoinput' && device.deviceId));
      setReady(true);
    }).catch(async () => {
      if (!active) return;
      setLabel('The camera is not available.');
      const listed = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (active) setDevices(listed.filter(device => device.kind === 'videoinput' && device.deviceId));
    });
    const refresh = () => {
      navigator.mediaDevices.enumerateDevices().then(listed => {
        if (active) setDevices(listed.filter(device => device.kind === 'videoinput' && device.deviceId));
      }).catch(() => {});
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => {
      active = false;
      setReady(false);
      navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
      hearing.current?.stop();
      stream?.getTracks().forEach(track => track.stop());
      if (video.current) video.current.srcObject = null;
    };
  }, [sourceId]);

  useEffect(() => {
    if (!ready) return undefined;
    let active = true;
    async function look() {
      if (!active || busy.current || hearing.current) return;
      const frame = frameOf(video.current);
      if (!frame) return;
      busy.current = true;
      try {
        const result = await desktop.attendance('greet', frame);
        if (!active) return;
        const seen = result?.face ?? null;
        if (seen) {
          setFace(seen);
          drawMesh(mesh.current, video.current, seen);
        } else if (!spoken.current && stepNow.current !== 'naming') {
          setFace(null);
          drawMesh(mesh.current, video.current, null);
        }
        if (stepNow.current === 'naming') return;
        if (result?.code === 'named' && result.name) {
          setStep('idle');
          stepNow.current = 'idle';
          setNamed(true);
          setLabel(`This is ${result.name}.`);
          if (spoken.current !== result.name) {
            spoken.current = result.name;
            say(result.name);
          }
        } else if (!spoken.current) {
          setNamed(false);
          setLabel(result?.code === 'unknown' ? 'Face found. Capture it, then save the name.' : (result?.message || 'Looking for one face.'));
        }
      } finally { busy.current = false; }
    }
    const timer = setInterval(() => { void look(); }, 900);
    void look();
    return () => { active = false; clearInterval(timer); };
  }, [desktop, ready]);

  async function captureFace() {
    const frame = frameOf(video.current);
    if (!frame) { setLabel('Wait for the camera, then capture.'); return; }
    const result = await desktop.attendance('greet', frame);
    if (!result?.face) { setLabel(result?.message || 'Look at the camera, then capture one face.'); return; }
    captured.current = { frame, face: result.face, portrait: portraitOf(video.current, result.face) };
    setFace(result.face);
    drawMesh(mesh.current, video.current, result.face);
    stepNow.current = 'naming';
    setStep('naming');
    setNamed(false);
    setLabel('Face captured. Save the name.');
  }

  async function remember(name) {
    const clean = spokenName(name);
    const shot = captured.current;
    if (clean.length < 2 || !shot) return;
    const result = await desktop.attendance('remember', { name: clean, portrait: shot.portrait, ...shot.frame });
    if (result?.code === 'named') {
      captured.current = null;
      stepNow.current = 'idle';
      setStep('idle');
      setNamed(true);
      setFace(result.face ?? shot.face);
      drawMesh(mesh.current, video.current, result.face ?? shot.face);
      setLabel(`This is ${result.name}.`);
      spoken.current = result.name;
      say(result.name);
      setPeople(result.people ?? []);
      setTyped('');
    } else setLabel(result?.message || 'Look at the camera and say your name once.');
  }

  function listen() {
    const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!Recognition) { setLabel('Type your name, then save it.'); return; }
    const recognition = new Recognition();
    hearing.current = recognition;
    recognition.lang = 'en-IN';
    recognition.onresult = event => { void remember(event.results[0][0].transcript); };
    recognition.onend = () => { hearing.current = null; setListening(false); };
    recognition.onerror = () => { hearing.current = null; setListening(false); setLabel('Type your name, then save it.'); };
    setListening(true);
    setLabel('Listening for your name.');
    recognition.start();
  }

  const place = face && video.current ? {
    left: `${(face.x + face.w / 2) * 100}%`,
    top: `${face.y * 100}%`,
  } : null;

  return <div className="attendance-camera">
    {devices.length > 0 && <label className="attendance-camera-source">Camera
      <select aria-label="Attendance camera" value={sourceId} onChange={event => setSourceId(event.target.value)}>
        <option value="">Default camera</option>
        {devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}
      </select>
    </label>}
    <div className="recall-stage attendance-face is-live" aria-label="Attendance camera">
      <video ref={video} muted playsInline autoPlay aria-label="Attendance camera"/>
      <canvas ref={mesh} className="face-mesh" aria-hidden="true"/>
      {named && place && <p className="name-hover" style={place} role="status">{label}</p>}
    </div>
    {step === 'idle' && !named && <div className="attendance-name-bar">
      <p role="status">{label}</p>
      <button type="button" className="button" disabled={!ready} onClick={() => void captureFace()}>Capture face</button>
    </div>}
    {step === 'naming' && <div className="attendance-name-bar">
      <p role="status">{label}</p>
      <div className="face-greeting-actions">
        <button type="button" className="button" disabled={listening} onClick={listen}>{listening ? 'Listening' : 'Say my name'}</button>
        <form onSubmit={event => { event.preventDefault(); void remember(typed); }}>
          <input aria-label="Your name" value={typed} maxLength={80} onChange={event => setTyped(event.target.value)} placeholder="Your name"/>
          <button type="submit" className="button">Save name</button>
        </form>
      </div>
    </div>}
    {people.some(person => person.portrait) && <div className="saved-faces" aria-label="Saved faces">
      {people.filter(person => person.portrait).map(person => <figure key={person.id}>
        <img src={person.portrait} alt=""/>
        <figcaption>{person.name}</figcaption>
      </figure>)}
    </div>}
  </div>;
}
