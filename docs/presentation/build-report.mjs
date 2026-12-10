import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const assets = 'C:/Users/storm/.grok/agent-host-daemon/projects/C-Users-storm-Documents-Codex-2026-12-05-so-work-stillvoice-workspace/assets';
const out = fileURLToPath(new URL('../StillVoice-RBVP-Project-Report.pdf', import.meta.url));
const img = (name) => `data:image/jpeg;base64,${readFileSync(`${assets}/${name}`).toString('base64')}`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>Still Voice OS × Cool-Rest Wrist Dock</title>
<style>
  @page { size: A4; margin: 16mm 15mm 18mm; }
  @page :first { margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; color: #1c2822; background: #fff; font-family: Georgia, "Times New Roman", serif; font-size: 11.2pt; line-height: 1.45; }
  h1, h2, h3 { font-weight: 600; color: #1e3a31; letter-spacing: -0.02em; }
  h2 { font-size: 18pt; margin: 0 0 8px; break-after: avoid; }
  h3 { font-size: 13pt; margin: 14px 0 4px; color: #3d5c4e; break-after: avoid; }
  p { margin: 0 0 8px; }
  .cover { min-height: 297mm; background: #fbf8f3; color: #1e3a31; display: flex; flex-direction: column; }
  .cover img.hero { width: 100%; height: 168mm; object-fit: cover; }
  .cover .plate { padding: 14mm 16mm 16mm; }
  .eyebrow { font: 600 9pt/1.3 "Segoe UI", sans-serif; letter-spacing: 0.16em; text-transform: uppercase; color: #54755f; margin: 0 0 8px; }
  .cover h1 { font-size: 28pt; line-height: 1.05; margin: 0 0 8px; }
  .cover .sub { font-size: 13pt; margin: 0 0 14px; }
  .meta { font: 10.5pt/1.45 "Segoe UI", sans-serif; color: #3d5148; }
  .section { break-before: page; }
  .lead { font-size: 12.2pt; }
  figure { margin: 10px 0 12px; break-inside: avoid; }
  figure img { width: 100%; height: auto; border-radius: 4px; }
  figcaption { font: 9pt/1.35 "Segoe UI", sans-serif; color: #5c6b63; margin-top: 4px; }
  ul, ol { margin: 0 0 8px; padding-left: 1.15em; }
  li { margin: 0 0 4px; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font: 9.2pt/1.35 "Segoe UI", sans-serif; break-inside: avoid; }
  th, td { text-align: left; vertical-align: top; padding: 5px 6px; border-bottom: 1px solid #d7e0d8; }
  th { color: #24584a; font-weight: 650; }
  .note, .warn { break-inside: avoid; padding: 8px 10px; margin: 10px 0 12px; border-radius: 6px; }
  .note { background: #f4f7f2; border-left: 4px solid #54755f; }
  .warn { background: #fbf6ef; border-left: 4px solid #8a5a32; }
  .note strong, .warn strong { font-family: "Segoe UI", sans-serif; }
  pre { font: 8.4pt/1.4 Consolas, monospace; background: #f6f3ec; padding: 8px 10px; border-radius: 6px; white-space: pre-wrap; break-inside: avoid; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 16px; }
  .footer-note { font: 8.5pt/1.3 "Segoe UI", sans-serif; color: #6a756e; margin-top: 16px; }
</style>
</head>
<body>
<section class="cover">
  <img class="hero" src="${img('report-cover.jpg')}" alt=""/>
  <div class="plate">
    <p class="eyebrow">NCERT Rashtriya Bal Vaigyanik Pradarshani</p>
    <h1>Still Voice OS × Cool-Rest Wrist Dock</h1>
    <p class="sub">A calm study desktop and a low-cost cooling wrist instrument for students whose hands hurt when they write.</p>
    <p class="meta">Project report · Hansraj Tiwari, founder<br>Subject #01 · lived experience, software, and hardware on one USB cable<br>Still Voice is a companion beside professional care. It is not therapy and it is not a medical device.</p>
  </div>
</section>

<section class="section">
  <p class="eyebrow">Abstract</p>
  <h2>What this project is</h2>
  <p class="lead">Still Voice is a quiet place to study when typing hurts. The software is StillVoice Workspace, a Windows study desktop founded by Hansraj Tiwari. The hardware is the Cool-Rest Wrist Dock, a small instrument the student rests a wrist on, joined to the laptop by one USB cable.</p>
  <p>The project joins two loops. Repeated key force and pen grip can reopen cracked skin. Pain and exam pressure can make that skin drier and itchier, which invites scratching. The dock lets the student rest the hand, shows a force of about zero newtons while the wrist is supported, keeps the plate cool without condensation, and logs sweat, temperature, and room air. The desktop lets the same student write by voice, look, or a switch, and pause with a short human-art break. Nothing in the system replaces a dermatologist or a mental-health clinician.</p>
  <div class="note"><strong>How to read the evidence.</strong> The study desktop described here is software that runs on the PC. The wrist dock is the locked hardware design for the exhibition build. SysBridge, the Windows helper beside the app, is ready for a sensor stream and currently reports <em>device-contract-required</em> until that stream is attached. A saved CSV can replay the booth if the cable is bumped.</div>
</section>

<section class="section">
  <p class="eyebrow">01 · Subject #01</p>
  <h2>Fifteen years, one scribe, one reason to build</h2>
  <p>Hansraj Tiwari has lived with psoriasis for 15 years, including painful hands. In high school, writing an exam hurt enough that a human scribe had to write for him. That is the origin of the project, not a case study of anyone else. In this report he is Subject #01: the person who lived the problem, built the response, and can test the cradle and the software on his own hands.</p>
  <p>NCERT’s Rashtriya Bal Vaigyanik Pradarshani asks for originality, a clear scientific principle, careful workmanship, low cost, and use to other people. The advantage here is not a secret component. It is that the builder can say what hurts, what must never be forced, and what a judge can try in five minutes.</p>
  <figure>
    <img src="${img('report-desk.jpg')}" alt="A quiet desk with a laptop, a notebook, and a small metal rest."/>
    <figcaption>Figure 1. The exhibition scene: a laptop running the study desktop, one cable, and a cool place to rest the wrist. The phone is a messenger. It does not become the computer.</figcaption>
  </figure>
</section>

<section class="section">
  <p class="eyebrow">02 · Scientific principle</p>
  <h2>Two loops, one student</h2>
  <h3>Physical loop: the Koebner phenomenon</h3>
  <p>Skin that already has psoriasis can form a new plaque where it is repeatedly injured. Ordinary typing is estimated here at about 3.1 newtons on a fingertip, again and again. A pen grip adds shear across cracked palms and fingertips. The project treats that repeated micro-trauma as a reason to stop asking the sore skin to be the keyboard.</p>
  <h3>Mental loop: the brain–skin axis</h3>
  <p>Pain plus exam pressure is not only a feeling. The project’s design rationale is that stress hormones, including cortisol made in the body and in the skin, dry the barrier, feed inflammation, and make itch easier to obey. Scratching then becomes another injury. A three-minute pause is there to interrupt that second loop before the hand goes back to the fissure.</p>
  <div class="cols">
    <div class="note"><strong>What the dock changes.</strong> The wrist rests. The demonstrator key falls from a press near 3.1 N to 0.0 N. Voice scribe is the daily path that aims at 0.0 N on the fingertip.</div>
    <div class="note"><strong>What the desktop changes.</strong> A spoken or looked-at command opens the work. A short Still Voice pause uses real poems, pictures, and music. It does not invent them.</div>
  </div>
  <p>These loops are the scientific frame of the exhibit. They are not a clinical trial result. The booth shows the mechanism a judge can press, cool, and log. It does not claim to heal psoriasis.</p>
</section>

<section class="section">
  <p class="eyebrow">03 · Still Voice</p>
  <h2>A calm companion, not a clinic</h2>
  <p>Still Voice, at stillvoice.life, is a quiet space for people who are overwhelmed, exhausted, or in pain. It is inspired by the Ode app and the Poetry Pharmacy idea: match a person with work that a human already made. The library is human. Poems such as those of W. B. Yeats, Rabindranath Tagore, and W. H. Davies are read by people. Paintings for slow looking, including works in the lineage of Hiroshige and Monet, are paintings. Music and stories are human.</p>
  <p>Software may listen, transcribe, estimate a cue, and match. It does not write the poem, paint the picture, or compose the music. That boundary is the point. Human creative work is not replaced by a generated substitute.</p>
  <div class="warn"><strong>Clinical boundary.</strong> Still Voice is not therapy and it is not art therapy. It does not replace a doctor, a dermatologist, or mental-health care. In this report it is an assistive study tool and a calm, arts-informed companion that can sit beside professional care.</div>
  <h3>On the study desktop</h3>
  <p>The desktop companion is optional. The student picks a creature or a younger self, can say “I’m stuck,” and can press “Too much” to make the screen quieter. Calm breathing is a timer and a caption. Fast breathing stays on the PC, with two confirmations, and is not on the phone. PC help shows a sentence before it changes a window or the volume. Lock can be cancelled. Hands off stops those actions.</p>
  <p>A paired phone can show the companion and the calm breaths. An approved private chat can ask for the same short cards. Neither the phone nor the chat can control Windows. The model, if the student turns it on, does not receive memories or drafts.</p>
</section>

<section class="section">
  <p class="eyebrow">04 · The operating system</p>
  <h2>StillVoice Workspace, and how a session runs</h2>
  <p>StillVoice Workspace is the study desktop on the Windows PC. It is an Electron application. The student sees a paper-quiet desktop, a Start menu, and windows that open and close like a small operating system. Hansraj Tiwari is named as founder on the boot screen, in Settings, and in About PC.</p>
  <h3>The student sets the pace</h3>
  <p>The boot screen says “At your own pace.” The workspace does not open itself. The student continues, chooses a mood, or skips check-in. If the PC is slow, the screen waits and says to take time. It does not trap the student. Focus Lock, when used, can be left. Sleep, restart, and shut down apply to the workspace, not to a locked Windows shell, unless a separate supervised showcase is intentionally armed.</p>
  <h3>Windows on the desktop</h3>
  <p>Start opens an app and the taskbar shows it. Several apps can be open together. Closing a window removes it from the taskbar, including a shortcut that had been opened. Minimising keeps the button and returns to the desktop. A running app can also be closed from its own taskbar button.</p>
  <figure>
    <img src="${img('exhibit-01-what-stillvoice-is.jpg')}" alt="StillVoice Workspace as a study desktop with Write, Study, Focus, and Camera."/>
    <figcaption>Figure 2. The four doors a judge sees first. The full desktop also holds school tools, a journal, a reader, a terminal, and a quiet break.</figcaption>
  </figure>
  <h3>What the student can do</h3>
  <table>
    <tr><th>Place</th><th>What it is for</th></tr>
    <tr><td>Write</td><td>Drafts on this PC. The caret and selection survive a break. Dictation is reviewed before it is inserted.</td></tr>
    <tr><td>Study</td><td>Today’s work, deadlines, and checklists.</td></tr>
    <tr><td>Focus</td><td>A timer with pause, resume, and an end. A running timer is not restarted by a later request.</td></tr>
    <tr><td>Camera</td><td>Gaze, blink, and head or hand pointing. Frames are not saved.</td></tr>
    <tr><td>Voice</td><td>“Open Write”, “Start a 10-minute focus timer”, “Show numbers”, “Go back”.</td></tr>
    <tr><td>School tools</td><td>Class roster, attendance, assignments, timetable, gradebook, notices, and resources. They stay on this computer.</td></tr>
    <tr><td>Journal and Reader</td><td>Subjects, saved positions, and passages. A citation can return to the source page.</td></tr>
    <tr><td>Files, backup, Terminal</td><td>Local files, a workspace backup, and a reviewed terminal. The phone cannot drive Terminal or Windows.</td></tr>
    <tr><td>Still Voice break</td><td>Breathing, a short guided pause, sound, a poem, and a quiet scene. Resume returns to the same draft.</td></tr>
    <tr><td>Reset Room</td><td>Five short grounding prompts and one small next step, saved only on this device.</td></tr>
  </table>
  <p>The exhibition direction for the booth skin is quieter than a full Windows taskbar: a warm cream field, sage green, a few floating controls, and a companion mark. The student can always leave. The working desktop above is what runs today and what the rest of this report describes.</p>
</section>

<section class="section">
  <p class="eyebrow">05 · Hands-free study</p>
  <h2>Look, blink, move a little, or speak</h2>
  <figure>
    <img src="${img('exhibit-03-touchless-input.jpg')}" alt="Gaze, blink, head or hand, and voice."/>
    <figcaption>Figure 3. Four inputs. None of them stores a photograph of the eye or the hand.</figcaption>
  </figure>
  <ul>
    <li><strong>Gaze.</strong> The student looks, rests, and the control selects. Calibration is for that camera and that screen. If alignment fails, selection stays off until it is checked again.</li>
    <li><strong>Blink.</strong> A normal blink does not click. A slightly longer blink, learned from the student, confirms.</li>
    <li><strong>Head or hand.</strong> A short movement from a comfortable centre moves the pointer. The hand must return toward centre before the next move. This is not mid-air typing.</li>
    <li><strong>Voice on the PC.</strong> A short command is heard locally. Examples: “Open Write”, “Pause timer”, “Scroll down”, “Choose number eight”.</li>
    <li><strong>Switch and large keys.</strong> A keyboard, a USB switch, or a scan of large groups remains available when the camera cannot see clearly.</li>
  </ul>
  <h3>Affect Check</h3>
  <figure>
    <img src="${img('exhibit-04-affect-check.jpg')}" alt="Face, pitch, and typing rhythm compared on the PC."/>
    <figcaption>Figure 4. Cues stay on the PC. The result is a reflection, not a diagnosis.</figcaption>
  </figure>
  <p>Affect Check is off until the student turns a sensor on. Face, voice pitch, and typing rhythm are separate. Two matching voice cues can break a close facial tie. They do not override a clear face. Words are discarded. Frames are not saved. The models unload when the window blurs, the screen locks, or the sensor is turned off. A short taskbar word such as Steady or Signal low can offer a Still Voice pause. It is not a medical reading.</p>
</section>

<section class="section">
  <p class="eyebrow">06 · One request</p>
  <h2>From a sentence to a note, a task, and a timer</h2>
  <figure>
    <img src="${img('exhibit-02-one-request.jpg')}" alt="A request is previewed, confirmed, then saved as a note, a task, and a timer."/>
    <figcaption>Figure 5. Nothing is written before confirm.</figcaption>
  </figure>
  <p>On the PC, or from a paired phone, a student can say an exact line. In Review, StillVoice shows the preview first. Confirm writes it. A second confirm does not duplicate it. Undo removes an unchanged note and its linked task. Undo does not stop a Focus timer that is already running.</p>
  <ul>
    <li>Open Study · Open Write · Open Focus</li>
    <li>Start a 10-minute focus timer</li>
    <li>Pause Focus timer · Resume Focus timer</li>
    <li>Create a Science task: Review chapter 3</li>
    <li>Save a Science note: The shaded leaf stayed wet.</li>
    <li>Save a Science note as a task: Compare evaporation in shade and sunlight.</li>
  </ul>
  <h3>Phone to PC</h3>
  <figure>
    <img src="${img('exhibit-05-study-bridge.jpg')}" alt="A private Discord message reaches StillVoice on the PC."/>
    <figcaption>Figure 6. The phone may be on mobile data. The PC uses its own internet. They do not need the same Wi-Fi.</figcaption>
  </figure>
  <p>Discord is a private direct message with one approved account. The bot does not need to sit in a classroom channel. Review is the default. Instant, turned on only at the PC, applies an exact typed note, task, or timer at once. A Discord voice note still waits. The student must reply to the bot’s preview with <em>!confirm</em>, <em>!cancel</em>, or <em>!edit</em> and the full corrected line. <em>!undo</em> replies to the receipt. A voice note cannot confirm itself.</p>
  <figure>
    <img src="${img('exhibit-06-local-speech.jpg')}" alt="A short voice note is transcribed on the PC."/>
    <figcaption>Figure 7. FFmpeg and Whisper run on the PC. The clip is at most 15 seconds and 512 KB. The audio is not sent to a cloud model and is not kept. Keyboard dictation is text the phone already wrote; the student can correct it before sending.</figcaption>
  </figure>
  <div class="note"><strong>Ask, when a paraphrase is wanted.</strong> An optional line beginning “Ask:” can request a structured suggestion. A separate line beginning “Note:” holds the student’s own words. A model suggestion is never applied without review. Exact commands remain the default and work with no model key.</div>
</section>

<section class="section">
  <p class="eyebrow">07 · Attendance and names</p>
  <h2>A class list, one face, no photograph</h2>
  <figure>
    <img src="${img('exhibit-07-attendance.jpg')}" alt="Roll number, then one face, with YuNet and SFace."/>
    <figcaption>Figure 8. Enrolment and check-in. The numbers are from a supervised camera check on this project, not a population study.</figcaption>
  </figure>
  <p>The teacher adds the name, class, and roll first. Only then can a face be enrolled: one person, decent light, three clear frames. YuNet finds the face. SFace produces a template of 128 numbers. Windows encrypts that template. The photograph is not stored, and the template is not written into the class CSV or the workspace backup.</p>
  <p>Check-in is for today. The student enters a roll number, then the camera compares that one enrolled template. On this project’s camera check, two frames of the same person scored about 0.833, and a different face scored about 0.030. A match is accepted at or above 0.363. The scan can mark Present once. It cannot overwrite a mark a teacher already made. A second face, a crowd, or a failed match asks for the teacher.</p>
  <p><strong>Name recall</strong> is separate. For one selected class, the live camera labels the person with the enrolled name and roll, or “Not recognized.” The best score must reach 0.363 and sit clearly above the next student. If two students are close, the system does not guess. Seeing the name does not mark Present.</p>
  <figure>
    <img src="${img('exhibit-08-safety-rules.jpg')}" alt="Five rules: preview, confirm once, undo, keep the timer, keep the teacher’s mark."/>
    <figcaption>Figure 9. The operating rule: do not guess a dangerous or duplicate action. Exact commands also work with no internet and no model key.</figcaption>
  </figure>
</section>

<section class="section">
  <p class="eyebrow">08 · Cool-Rest Wrist Dock</p>
  <h2>Three instruments on one cable</h2>
  <p>The dock is the low-cost hardware, aimed at about ₹1,230 to ₹1,400, and at about ₹1,300 when copied for another student with palmoplantar psoriasis, hand eczema, psoriatic arthritis, repetitive strain, or exam anxiety. It is three jury-facing instruments, not a wearable medical monitor.</p>
  <figure>
    <img src="${img('report-wrist-dock.jpg')}" alt="A cutaway study drawing of the cradle, foil strips, and a separate wooden key."/>
    <figcaption>Figure 10. A study drawing of the cradle and the Press Me key. The numbered stack and the pin map below are the build specification. This picture is not a fabrication drawing.</figcaption>
  </figure>
  <h3>Instrument A — Koebner force guard</h3>
  <p>An FSR402 sits under a flat wooden keycap. An 8 mm rubber or foam dot is centred on the key so the press lands on the sensor’s active circle, not the rim. The divider is 3.3 V, then the FSR, then ADS1115 input A0, then 10 kΩ to ground. The key is sampled at 20 Hz. The firmware holds the peak inside a 200 ms window. Conductance, one divided by the sensor resistance, is turned into newtons with a piecewise table. That table is calibrated on a digital kitchen scale at 0, 50, 100, 200, and 500 g, ten repeats, with R² above 0.95. The honest claim is a tactile demonstrator with about ±15% repeatability: the judge presses near 3.1 N, then rests the wrist and sees 0.0 N. At home the same key can be a gentle palm tap for push-to-talk.</p>
  <h3>Instrument B — thermal truth cradle</h3>
  <p>A sanded 2 mm aluminium plate, 80 by 120 mm, sits over a 100 g pharmacy gel pack chilled to 6–10 °C and sealed in a zip-lock bag. Five millimetres of EVA foam under the pack keeps the cold from dumping into the desk. A felt or foam spacer, 1–2 mm, between the pack and the metal lets the plate settle at 23–25 °C for 15–20 minutes. That is cool without a cold shock. At a room example of 29.1 °C and 62% relative humidity, the dew point is about 21 °C, so 23–25 °C stays above it. Condensation should not form and should not corrupt the sweat reading. A DS18B20 taped under the plate and a DHT22 in the room air are read every 5 seconds. Their difference is the cooling curve, delta_c. Dry room air can be warned, not ignored.</p>
  <h3>Instrument C — sweat-stress foil, and an optional pulse</h3>
  <p>Two smooth aluminium foil strips, 1 cm apart, lie on two layers of electrical insulation tape so they are isolated from the plate. A soft Velcro strap holds light contact. The circuit on ADS1115 input A1 is 3.3 V, then 470 kΩ, then foil strip 1. Foil strip 2 returns to ground. A short between the strips cannot push more than about 7 µA through skin. A 47 kΩ resistor and 1 µF capacitor low-pass the signal at about 3.4 Hz so 50 Hz mains hum is rejected. Samples at 10 Hz are averaged. A card of five resistors, 100 kΩ, 470 kΩ, 1 MΩ, 2.2 MΩ, and 4.7 MΩ, calibrates the reading into microsiemens and a quality number. An optional MAX30102 on the same I2C bus, address 0x57, can add heart rate and the interval between beats, sampled internally at 100 Hz, as “heart follows breath.” It is optional. The exhibit does not depend on it.</p>
</section>

<section class="section">
  <p class="eyebrow">09 · Build sheet</p>
  <h2>Pins, stack, and the packet</h2>
  <p>The controller is an ESP8266 NodeMCU with a CP2102 USB chip. Wi-Fi is turned off in setup so the radio does not spike the supply or stir the analogue readings. Every sensor is fed from 3.3 V and a common ground. The laptop should be on battery, or the USB path should be isolated, whenever skin touches foil.</p>
  <table>
    <tr><th>Function</th><th>Connection</th></tr>
    <tr><td>I2C clock and data</td><td>D1 (GPIO5) = SCL, D2 (GPIO4) = SDA. ADS1115 at 0x48. Optional MAX30102 at 0x57. Leads shorter than 15 cm.</td></tr>
    <tr><td>Force, FSR402</td><td>ADS1115 A0. 3.3 V → FSR402 → A0 → 10 kΩ → GND.</td></tr>
    <tr><td>Foil conductance</td><td>ADS1115 A1. 3.3 V → 470 kΩ → foil 1. Foil 2 → GND. 47 kΩ + 1 µF into A1.</td></tr>
    <tr><td>Plate temperature</td><td>DS18B20 on D6 (GPIO12), 4.7 kΩ pull-up to 3.3 V. Not on D4: that pin is tied to the onboard LED and to boot.</td></tr>
    <tr><td>Room air</td><td>DHT22 on D5 (GPIO14), 10 kΩ pull-up to 3.3 V, read every 5 seconds.</td></tr>
  </table>
  <h3>Five layers, bottom to top</h3>
  <ol>
    <li><strong>Enclosure.</strong> A ventilated box for the breadboard, the ESP8266, the ADS1115, and a zip-tied Micro-USB strain relief.</li>
    <li><strong>Thermal backing.</strong> 5 mm EVA foam, so the gel pack does not heat the desk and the electronics stay shielded.</li>
    <li><strong>Cold core.</strong> The sealed 100 g pack at 6–10 °C, then the 1–2 mm spacer. A spare pack waits in an insulated box and is rotated every 20–25 minutes.</li>
    <li><strong>Cool plate.</strong> The sanded 2 mm aluminium plate. The DS18B20 is taped tightly underneath.</li>
    <li><strong>Skin interface.</strong> A soft cotton buffer on the cooling zone. Two layers of insulation tape under the foil strips. A soft Velcro strap.</li>
  </ol>
  <h3>The packet every 200 milliseconds</h3>
  <p>The dock speaks newline-delimited JSON at 115200 baud. This is the device contract. It is a serial document for SysBridge, not a public web API. One line looks like this:</p>
  <pre>{"ts":124800,"force_n":0.00,"gsr_uS":4.20,"gsr_q":0.95,"plate_c":24.2,"amb_c":29.1,"delta_c":4.9,"rh_pct":62.0,"hr_bpm":72,"ibi_ms":833}</pre>
  <table>
    <tr><th>Field</th><th>Meaning</th></tr>
    <tr><td>ts</td><td>Milliseconds since the dock started this session.</td></tr>
    <tr><td>force_n</td><td>Peak force in newtons. About 0.00 while the wrist rests.</td></tr>
    <tr><td>gsr_uS</td><td>Skin conductance in microsiemens, after the resistor-card calibration.</td></tr>
    <tr><td>gsr_q</td><td>Signal quality, from 0 to 1.</td></tr>
    <tr><td>plate_c</td><td>Aluminium plate temperature, degrees Celsius.</td></tr>
    <tr><td>amb_c</td><td>Room temperature from the DHT22.</td></tr>
    <tr><td>delta_c</td><td>Room temperature minus plate temperature. The cooling curve.</td></tr>
    <tr><td>rh_pct</td><td>Relative humidity. Used to watch the dew point.</td></tr>
    <tr><td>hr_bpm, ibi_ms</td><td>Optional pulse rate and beat interval. Omitted when the pulse sensor is absent.</td></tr>
  </table>
  <p>The intended route is SysBridge into StillVoice Workspace. The workspace already listens on port 42913 for its own local desktop. SysBridge itself talks to the app in versioned JSON lines. Today, a telemetry-status request answers <em>connected: false</em> and <em>state: device-contract-required</em>. That is deliberate until the ESP8266 stream is attached. Every accepted packet is to be appended to a CSV so the booth can replay a black-box log if the cable is pulled. Demo and replay must be obvious on screen, so a judge can see live data and recorded data as different things.</p>
  <figure>
    <img src="${img('exhibit-09-architecture.jpg')}" alt="Models, private storage, and what stays outside the PC."/>
    <figcaption>Figure 11. Where work runs once the dock is attached. Models and the roster stay on the PC. The cable carries measurements. Discord or Telegram carries a study message only.</figcaption>
  </figure>
</section>

<section class="section">
  <p class="eyebrow">10 · Safety and the cuts</p>
  <h2>What must not happen at the booth</h2>
  <div class="warn"><strong>Skin and electricity.</strong> Battery power, or an isolator, whenever foil touches skin. The foil circuit is limited to about 7 µA. Gel packs stay sealed. A fresh pair of foil strips is fitted, and the plate is wiped with alcohol, between visitors. Foil is never placed on an open fissure or a bleeding plaque.</div>
  <p>These parts were tried or considered and are permanently out. They are not waiting to be added back.</p>
  <ul>
    <li>An ultrasonic distance sensor. It false-triggers in a crowd and its 5 V pin is a risk beside this 3.3 V dock.</li>
    <li>A DHT11. The room sensor is a DHT22.</li>
    <li>A three-wire analogue pulse sensor on A0. That input belongs to the force key.</li>
    <li>Mid-air typing in front of a webcam. It tires the shoulder and stretches sore knuckles. Pointing is a short move from centre, not a keyboard in the air.</li>
    <li>A kiosk that cannot be closed. The student can always leave.</li>
    <li>A throat microphone. Speech uses the ordinary microphone, and only when the student turns it on.</li>
  </ul>
</section>

<section class="section">
  <p class="eyebrow">11 · A day, and five minutes</p>
  <h2>Four uses, then the judging path</h2>
  <ol>
    <li><strong>Study without the fingertip.</strong> The wrist rests on the cool plate. Voice scribe or gaze writes. The force key, if shown, reads near 0.0 N.</li>
    <li><strong>Catch the exam spike.</strong> Conductance, a restless timer, or an Affect Check cue can offer a three-minute Still Voice pause before scratching. The student chooses it. The pause uses human work, then returns to the same draft.</li>
    <li><strong>A log for a clinician.</strong> The CSV is an objective record of force, microsiemens, plate and room temperature, humidity, and optional pulse. It is something to take to a dermatologist. It is not a diagnosis.</li>
    <li><strong>A copy another student can afford.</strong> The same cradle, at about ₹1,300, for hands that cannot spend a day on a keyboard.</li>
  </ol>
  <figure>
    <img src="${img('exhibit-10-judge-demo.jpg')}" alt="Five steps for a short judging demonstration."/>
    <figcaption>Figure 12. If the camera or the network fails, the same study sentence is typed on the PC. The dock’s CSV replay covers a bumped cable.</figcaption>
  </figure>
  <h3>What a judge can try</h3>
  <ol>
    <li>Press the wooden key and read the newtons. Rest the wrist and read about zero.</li>
    <li>Read plate temperature, room temperature, and delta_c. The plate should be cool and above the dew point.</li>
    <li>Open Write by voice or gaze. Show that the draft is on this PC.</li>
    <li>Send “Save a Science note as a task: Compare evaporation in shade and sunlight.” Show the preview before confirm.</li>
    <li>Confirm once. Point to the note, the task, and the timer. Show that a second confirm does not duplicate them, and that cancelling a bad timer line leaves the running timer alone.</li>
  </ol>
  <div class="note"><strong>Limits, said in the same breath as the demo.</strong> The force key is a calibrated demonstrator, about ±15%, not a laboratory load cell. Conductance is calibrated to a resistor card, not to a medical galvanic standard. One camera check produced the attendance scores 0.833, 0.030, and the 0.363 threshold. Name recall refuses a close pair rather than guessing. Affect Check is not a diagnosis. Still Voice is not treatment. The sensor cable is specified and the desktop is running; the live JSON stream is connected when the dock is plugged in and the contract status changes from device-contract-required.</div>
  <p class="footer-note">Still Voice OS × Cool-Rest Wrist Dock · Hansraj Tiwari · a companion beside professional care, not a replacement for it.</p>
</section>
</body>
</html>`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
await page.pdf({
  path: out,
  format: 'A4',
  printBackground: true,
  preferCSSPageSize: true,
  margin: { top: '0', right: '0', bottom: '0', left: '0' },
});
await browser.close();
console.log(out);
