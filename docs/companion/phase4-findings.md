# Companion phase 4 — findings before the calm kit

Baseline before this phase, branch `companion` at `7809d94`: `npm test` — 247 pass, 0 fail.

## What can be reused

| Need | Where it already lives | What is new |
|---|---|---|
| StillVoice break | `src/Student.jsx` 146–169. Choices include silence, local sound, a spoken session, one poem, and the still lakeshore image at `/landscape.png`. Playback is `src/media.js`. | Calm breathing is a separate pacer. “Just sit with the lake” opens this image with no audio unless the student asks. |
| Grounding | `src/Studio.jsx` 27–33, five Reset Room prompts. WHO and NHS links are at lines 36–37. | A 60-second “notice 5 things” path reuses those five sentences. It does not save a next step. |
| Focus | `src/core/workspace.mjs` `focusAction`. A running timer is not restarted by start. Focus Lock is `src/App.jsx` `focusLocked`. | Low-stim never sets Focus Lock. Power breathing refuses while Focus Lock or Low-stim is on. After a finished focus block the companion may offer one calm choice, inside the existing 10-minute line gap. |
| Quiet View and Do not disturb | Settings checkboxes in `src/App.jsx` around 1119–1122. The dock already folds when either is on. | Low-stim snapshots those flags and puts them back on exit. |
| Reduced motion | Class `reduce-motion` on the desktop. The StillVoice mark already stops breathing when `reduced` is set (`Student.jsx` 150). | The pacer shows a text count and does not animate. |
| Wallpaper | `data-wallpaper` on the desktop root, `src/App.jsx` about 1213–1220. | Low-stim forces `plain` only while it is on. |
| Taskbar clock | `src/SystemPanels.jsx` `DateTray` 95–107. The time format is hour and minute, not seconds. The bell badge is the `<i>` inside `.tray-bell`. | Low-stim hides the badge and notification flyout. There is no seconds field to remove. |
| Study Bridge preview | `src/connect/useStudyBridge.jsx` keeps one `preview`. The floating card is `src/App.jsx` about 1244. | While Low-stim is on, the card is hidden and a pure queue keeps each preview. Exit shows them again. |
| Stuck ladder pause | `handleStuck('pause')` in `src/App.jsx` calls `takeBreak()`. | That action opens cyclic sigh for 2 minutes. |
| Voice commands | `src/core/voice-commands.mjs`. | Add “Too much” and “I need quiet” in English, Hindi, and Odia, plus “stop”. |
| Attendance greeting | `src/attendance/FaceGreeting.jsx` 40, `new SpeechSynthesisUtterance(\`This is ${name}.\`)`. | Not changed. |
| Staff passphrase | `desktop/attendance-host.mjs` 13–25, scrypt N=16384. | Grown-up unlock uses the same scrypt shape in its own file. It is not the staff secret. |
| Speech today | `desktop/speech.mjs` is offline dictation (Whisper). `desktop/voice.mjs` is the English command recognizer. sherpa-onnx is already required for recognition, not for speaking. `scripts/Setup-VoicePack.mjs` checks SHA-256 and refuses a mismatch. | A new speaking path. Dictation and Discord voice stay as they are. |

## Risks

- The Balban paper describes the cyclic sigh and a 5-minute practice. It does not publish millisecond cues. The pacer uses a fixed 2 s inhale, 1 s top-up, and 6 s exhale so the timer can be tested. That schedule is a reading of the instructions, not a number from the paper.
- Power breathing can make someone light-headed. The safety card and both confirmations run every time. Holds end at 60 seconds. Cold exposure is not described.
- Kokoro and Piper files are large and are not in git. If a hash is not in the manifest, setup refuses to download. Odia has no local neural voice in this stack.
- Low-stim must not write over the draft. It changes appearance flags in memory and writes the previous values back.
- Hindi and Odia “Too much” phrases need a native-speaker check.

## Gate

- `npm test`: 257 pass, 0 fail. Baseline before this phase was 247 pass.
- `npm run test:e2e`: pass.
- `node tests/companion.e2e.mjs`: pass, including Too much, Low-stim, cyclic sigh, switch Space, Esc, the voice stop event, and the reduced-motion text pacer.
- `node --test tests/attendance-host.test.mjs`: 2 pass.
- `node --test tests/attendance.electron.mjs`: pass. Add student still does not open the camera.
- `node tests/study-discord.electron.mjs`: pass.
- One Electron window was opened with `--mode=dev`. Port 42913 opened, then the process was closed and the port was free.
- Kokoro and Piper were not installed. The setup script refuses to download until a real SHA-256 is written in `desktop/companion-voices.json`. A Windows system voice, Microsoft David (en-US), spoke “Breathe out slowly. You can stay right here.” No Hindi or Odia voice was heard.
