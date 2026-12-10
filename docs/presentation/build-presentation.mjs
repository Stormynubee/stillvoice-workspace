import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const assets = 'C:/Users/storm/.grok/agent-host-daemon/projects/C-Users-storm-Documents-Codex-2026-12-05-so-work-stillvoice-workspace/assets';
const out = fileURLToPath(new URL('../StillVoice-How-It-Works.pdf', import.meta.url));
const src = (name) => `data:image/jpeg;base64,${readFileSync(`${assets}/${name}`).toString('base64')}`;

const slides = [
  {
    kind: 'title',
    image: src('readme-banner.jpg'),
  },
  {
    kind: 'poster',
    kicker: '01 · The desktop',
    image: src('exhibit-01-what-stillvoice-is.jpg'),
    caption: 'StillVoice Workspace is an Electron study desktop that runs on the student’s own Windows PC. Write, Study, Focus, and Camera are apps inside that desktop. Exact commands do not need an account or an internet connection.',
  },
  {
    kind: 'text',
    kicker: 'How a session starts',
    title: 'The student sets the pace.',
    points: [
      ['Boot', 'The screen says “At your own pace.” Nothing enters the workspace until the student continues and chooses a mood, or skips check-in.'],
      ['Windows inside the desktop', 'Start opens an app. It appears on the taskbar. Close removes it. Minimize keeps the button and returns to the desktop.'],
      ['The StillVoice account', 'The showcase can run in the Windows account named StillVoice. The ordinary framed app is used for daily study. Overlay mode is only for the prepared demonstration.'],
      ['Founder', 'Hansraj Tiwari is named on the boot screen, in Settings, and in About PC.'],
    ],
  },
  {
    kind: 'poster',
    kicker: '02 · One request',
    image: src('exhibit-02-one-request.jpg'),
    caption: 'One sentence can become a note in Write, a linked task in Study, and a Focus timer. In Review, the PC shows a preview first. Nothing is saved until that preview is confirmed.',
  },
  {
    kind: 'poster',
    kicker: '03 · Touchless input',
    image: src('exhibit-03-touchless-input.jpg'),
    caption: 'Gaze, blink, head or hand movement, and voice all drive the same on-screen controls. The camera is used only while that input is on. Frames and eye images are not saved. Keyboard and mouse remain available.',
  },
  {
    kind: 'poster',
    kicker: '04 · Affect Check',
    image: src('exhibit-04-affect-check.jpg'),
    caption: 'Affect Check is optional and stays on the PC. Face, voice pitch, and typing rhythm are separate cues. Voice can break a close facial tie. A clear facial result stays. It is not a medical test, and spoken words are not kept.',
  },
  {
    kind: 'poster',
    kicker: '05 · Study Bridge',
    image: src('exhibit-05-study-bridge.jpg'),
    caption: 'The phone sends a private Discord message. The PC uses its own internet, so the phone does not need the same Wi-Fi. Review asks before a change. Instant applies an exact typed note, task, or timer. A voice note still waits for confirmation.',
  },
  {
    kind: 'poster',
    kicker: '06 · Local speech',
    image: src('exhibit-06-local-speech.jpg'),
    caption: 'A Discord voice note is a short clip in a private DM, up to 15 seconds and 512 KB. FFmpeg prepares it on the PC, and a local Whisper model writes the English transcript. The audio is not sent to a cloud model and is not kept. The student confirms before any change.',
  },
  {
    kind: 'poster',
    kicker: '07 · Attendance',
    image: src('exhibit-07-attendance.jpg'),
    caption: 'The teacher adds the student first, then enrolls one face. YuNet finds the face. SFace makes a 128-number template, encrypted by Windows. No photograph is stored. A check-in is roll number, then that student’s face. A match at or above 0.363 can mark Present once.',
  },
  {
    kind: 'text',
    kicker: 'Name recall',
    title: 'The camera can name the person in view.',
    points: [
      ['One class only', 'Recall names compares the live face with students enrolled in the selected class.'],
      ['A clear match', 'The label shows the student’s name and roll when the best score is at least 0.363 and clearly ahead of the next student.'],
      ['No guess', 'A different face, a second person, poor light, or two close scores shows “Not recognized.”'],
      ['Attendance stays separate', 'Seeing the name does not mark Present. The teacher can still mark the roll by hand.'],
    ],
  },
  {
    kind: 'poster',
    kicker: '08 · Safety rules',
    image: src('exhibit-08-safety-rules.jpg'),
    caption: 'The PC does not guess. A preview saves nothing. Confirming twice does not duplicate the note or task. Undo removes that note and task only. A running Focus timer is not reset. A teacher’s attendance mark is never replaced by a scan.',
  },
  {
    kind: 'poster',
    kicker: '09 · Where the work runs',
    image: src('exhibit-09-architecture.jpg'),
    caption: 'The Windows PC runs the Electron app and the local models: Whisper for speech, YuNet to find a face, SFace to compare a template, and the expression and pitch models. Notes and the roster stay on this PC. Discord or Telegram carries the message only. The phone cannot control Windows or Terminal.',
  },
  {
    kind: 'text',
    kicker: 'Hardware',
    title: 'Ordinary parts. No custom board.',
    points: [
      ['PC', 'Runs StillVoice, the models, and the encrypted attendance file.'],
      ['Camera', 'Used for gaze, blink, hand or head pointing, Affect Check, and attendance. Frames are not saved.'],
      ['Microphone', 'Used for spoken commands, Discord voice notes, and pitch. The recording is not kept.'],
      ['Phone, speakers, keyboard', 'The phone sends text or a short voice note. Speakers read text aloud. Keyboard and mouse are always a fallback.'],
    ],
  },
  {
    kind: 'poster',
    kicker: '10 · Five minutes for the judges',
    image: src('exhibit-10-judge-demo.jpg'),
    caption: 'Open Write by gaze or voice. Send one study request and show that the preview saves nothing. Confirm, then point to the note, the linked task, and the running timer. Show that a wrong timer change can be cancelled. Scan one roll, and show that a wrong roll is refused.',
  },
  {
    kind: 'lines',
    kicker: 'Practice lines for the bot',
    title: 'Say or type these in the private DM.',
    lines: [
      'Open Study',
      'Open Write',
      'Start a 10-minute focus timer',
      'Pause Focus timer',
      'Create a Science task: Review chapter 3',
      'Save a Science note: The shaded leaf stayed wet.',
      'Save a Science note as a task: Compare evaporation in shade and sunlight.',
    ],
    note: 'Reply to the bot’s own preview with !confirm, !cancel, or !edit followed by the full corrected line. A voice note always waits for that reply.',
  },
  {
    kind: 'text',
    kicker: 'Companion',
    title: 'A quiet presence, not a clinic.',
    points: [
      ['Beside study', 'The student can keep a lakeshore creature or a drawn younger self. It can be turned off. Nothing sulks if they leave.'],
      ['Too much', 'One action makes the desktop quieter. The student chooses it. The app does not decide they are overwhelmed.'],
      ['Breathing', 'Calm patterns stay on the PC and the phone. Fast energise breathing stays on the PC, sitting down, behind a safety card.'],
      ['PC help', 'Window and volume changes show a preview first. Lock waits ten seconds and can be cancelled. Hands off stops every PC action.'],
    ],
  },
  {
    kind: 'lines',
    kicker: 'Companion in chat',
    title: 'Private chat only. No PC control from the phone.',
    lines: [
      'pet',
      'breathe sigh',
      'toomuch',
      'quiet',
      'stuck',
    ],
    note: 'These stay in an approved one-to-one chat. They do not open Windows, Terminal, or a PC action. Energise breathing is not offered here.',
  },
];

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>StillVoice Workspace — How it works</title>
<style>
  @page { size: 13.333in 7.5in; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #f7f4ef; color: #1c2b24; font-family: Georgia, "Times New Roman", serif; }
  .slide { width: 13.333in; height: 7.5in; max-height: 7.5in; break-after: page; break-inside: avoid; position: relative; overflow: hidden; background: #f7f4ef; }
  .slide:last-child { break-after: auto; }
  .title { display: grid; place-items: center; align-content: center; padding: 0.55in; text-align: center; }
  .title img { width: 9.4in; height: auto; max-height: 4.6in; object-fit: contain; }
  .title p { margin: 0.35in 0 0; font-size: 22px; letter-spacing: 0.04em; color: #24584a; }
  .poster { display: grid; grid-template-rows: auto 1fr auto; height: 100%; padding: 0.28in 0.38in 0.28in; }
  .kicker { margin: 0 0 0.12in; font: 600 15px/1.2 "Segoe UI", sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #24584a; }
  .poster img { width: 100%; max-height: 5.45in; object-fit: contain; background: #f7f4ef; }
  .caption { margin: 0.14in 0 0; font-size: 16px; line-height: 1.35; }
  .text { padding: 0.62in 0.78in; }
  .text h1 { margin: 0.08in 0 0.28in; font-size: 42px; font-weight: 600; letter-spacing: -0.03em; color: #17362d; }
  .points { display: grid; grid-template-columns: 1fr 1fr; gap: 0.22in 0.4in; }
  .points h2 { margin: 0 0 0.06in; font-size: 20px; color: #24584a; }
  .points p { margin: 0; font-size: 16px; line-height: 1.4; }
  .lines { padding: 0.58in 0.8in; }
  .lines h1 { margin: 0.08in 0 0.22in; font-size: 40px; font-weight: 600; color: #17362d; }
  .lines ol { margin: 0; padding: 0; list-style: none; display: grid; gap: 0.1in; }
  .lines li { font-size: 22px; padding: 0.08in 0.16in; border-left: 4px solid #24584a; background: #fffdf8; }
  .lines .note { margin-top: 0.28in; font-size: 16px; line-height: 1.4; }
  footer.mark { position: absolute; right: 0.38in; bottom: 0.18in; font: 12px/1 "Segoe UI", sans-serif; color: #6d7a72; }
</style>
</head>
<body>
${slides.map((slide, index) => {
  const mark = `<footer class="mark">Hansraj Tiwari · ${index + 1} / ${slides.length}</footer>`;
  if (slide.kind === 'title') {
    return `<section class="slide title"><img src="${slide.image}" alt="StillVoice Workspace, founded by Hansraj Tiwari"/><p>How the study desktop works</p>${mark}</section>`;
  }
  if (slide.kind === 'poster') {
    return `<section class="slide poster"><p class="kicker">${slide.kicker}</p><img src="${slide.image}" alt=""/><p class="caption">${slide.caption}</p>${mark}</section>`;
  }
  if (slide.kind === 'lines') {
    return `<section class="slide lines"><p class="kicker">${slide.kicker}</p><h1>${slide.title}</h1><ol>${slide.lines.map(line => `<li>${line}</li>`).join('')}</ol><p class="note">${slide.note}</p>${mark}</section>`;
  }
  return `<section class="slide text"><p class="kicker">${slide.kicker}</p><h1>${slide.title}</h1><div class="points">${slide.points.map(([heading, body]) => `<div><h2>${heading}</h2><p>${body}</p></div>`).join('')}</div>${mark}</section>`;
}).join('\n')}
</body>
</html>`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'networkidle' });
await page.pdf({
  path: out,
  printBackground: true,
  preferCSSPageSize: true,
  width: '13.333in',
  height: '7.5in',
  margin: { top: '0', right: '0', bottom: '0', left: '0' },
});
await browser.close();
console.log(out);
