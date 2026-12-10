# Companion phase 3 — findings before the stuck helper

Baseline before this phase, branch `companion` at `bc77a1b`: `npm test` — 233 pass, 0 fail.

The detector will be a pure function over events `{ type, t, app, ref }`. `ref` is a short opaque token (a page index or a task id), never title, body, or file name. The phase text says events are type + timestamp + app only, and also asks to tell the same page or the same task apart. A numeric or id `ref` is the smallest field that makes S5 and S6 possible without storing content. Tests reject any other key.

## Signals and where they come from

| Signal | What exists | What is new |
|---|---|---|
| S1 Write stall | `editDocument` in `src/core/workspace.mjs` 193–237 applies `insert` / `space` / `backspace` / `replace` on the active draft. The Write textarea calls `edit` from `App.jsx` 262. Focus of the draft is the textarea `aria-label="Draft"` in `src/Student.jsx`. | No stall event. `App.jsx` `edit` will emit `insert` or `delete` with app `write` only. The detector measures time since the last insert. |
| S2 Delete churn | Same `editDocument` path. Backspace and undo are types, not text. | Emit `delete` for backspace and `undo` for undo. No characters. |
| S3 Input friction | Dwell controller `src/camera/controls.mjs` 54–92 returns `activate` once, and resets when the target changes (`controls.mjs` 77–80). `useCamera.js` 490–503 applies that. `trackingSignal === 'slow'` is set in `useCamera.js` around 558. Copy is already “Tracking is too slow” in `src/camera/Camera.jsx` 41. Switch scan is `SwitchKeyboard.jsx`; there is no long-press today. | Emit `dwell-cancel` when a dwell or blink aim ends before `activate`. Emit `slow` while the signal stays `slow`, with start time kept in the detector. Long-press is new on the switch select control, default 1.5 s, and it only calls self-report. |
| S4 App ping-pong | `openApp` `src/App.jsx` 446–469 updates `runningApps` (max 8) and `resumeApp`. `closeRunning` is 471–479. | Emit `switch` when `openApp` changes the id. Progress events (`insert`, task status, focus start/finish) mark the window so switches alone are not progress. |
| S5 Reader loop | `src/tools/DocumentTools.jsx` 80–89 keeps `pageNumber` and Previous/Next. Selection resume is journal bookmarks, not a live scroll stream. | Emit `reader` with `ref` = page number only when the page changes or the reader stays focused. No page text. |
| S6 Task bounce | Tasks live on workspace state (`completed` checkbox in `src/Student.jsx`). Opening a task is `openApp` / draft link, not a dedicated event. | Emit `task` with `ref` = task id (not title) when Study opens that task. A status change emits `task-progress` with the same id. |
| S7 Self-report | Voice map `src/core/voice-commands.mjs` 29–58 has no “I'm stuck”. No Ctrl+Shift+H. Companion panel is `src/companion/Companion.jsx`. | Add en/hi/or phrases, the shortcut, the panel button, and switch long-press. These open the ladder even when unprompted offers are off. |
| Reset | Focus break is `focus.phase` in `src/core/workspace.mjs` `focusAction`. StillVoice break is `openApp('stillvoice')` via `takeBreak` in `App.jsx`. Blur and lock already suspend voice in `desktop/main.mjs`. | Emit `reset` when a break starts, or the window has been blurred or the screen locked for more than 60 s. |

## Exclusions

Attendance, the kiosk (`status.kiosk`), Affect Check (`app === 'affect'`), Private check-in (`usePrivateCheckIn` `open`), Reset Room (`app === 'reset'`), Focus Lock (`focusLocked`), Quiet View and Do not disturb are already booleans in `App.jsx`. Terminal “command running” is the integrated session in `useTerminalSession.js`, not the command text. The detector receives a `blocked` flag and returns nothing.

## Not emitted today

Nothing in the companion listens to edits, dwell cancels, page numbers, or task opens. Phase 1 growth listens to focus finish, task completion, draft blur, and leaving StillVoice. Those stay. Stuck events are a separate in-memory list, last 10 minutes, dropped on reset.

## False-alarm benchmark

Synthetic traces only, replayed through `detectStuck`. 10 ordinary study traces and 10 stuck traces.

| Sensitivity | Ordinary traces | False alarms | Stuck traces | Hits |
|---|---|---|---|---|
| Gentle | 10 | 0 | 10 | 10 |
| Balanced | 10 | 0 | 10 | 10 |

These are not real students. A pause can be thinking. Camera and switch false alarms were not measured with a person.

## Risks

- A content-free `ref` is required for S5 and S6. It must stay a page index or task id.
- Emitting on every keystroke is only `{ type, t, app }`. The textarea value must not be copied into the event.
- Dwell cancel can be noisy if every target change counts. Count a cancel only after progress had started and activation did not happen.
- The 90 s Gentle stall makes the e2e wait. That wait is the real threshold, not a test-only shortcut.
- “Make dwell slower” changes `settings.motionDwell` and must undo within 10 s. It must not write the draft.
- “Start a 10-minute focus” must use the existing `focusAction` start, which leaves a running timer alone (`workspace.mjs` start only from idle or paused).
- “Ask my companion” must preview the exact payload Phase 2 sends, and must not attach a paragraph unless the box is ticked.
- Glow must not take focus or add a switch-scan stop. No `data-workspace-control` on the glow itself.
- Hindi and Odia “I'm stuck” phrases need a native-speaker check, same as earlier lines.
- “Make dwell slower” moves to the next value in the existing dwell list that is at least 200 ms slower. The camera only keeps those listed times. The panel shows the time it actually set, and Undo puts the previous value back.
- A terminal command blocks noticing only while the draft is being handed to the shell. The shell does not report a separate “still running” bit to the page.
- Screen lock sends `stillvoice:screen-lock` from the existing lock handler. A blur or a hidden window resets the count only after 60 seconds.

## Gate

- `npm test`: 247 pass, 0 fail. Baseline before this phase was 233 pass.
- `npm run test:e2e`: pass.
- `node tests/companion.e2e.mjs`: pass, including consent, the write stall, Ctrl+Shift+H, Make this smaller, dwell Undo, Not now, and Why did you show up?
- `node --test tests/attendance-host.test.mjs`: 2 pass.
- `node --test tests/attendance.electron.mjs`: pass. Add student still does not open the camera.
- `node tests/study-discord.electron.mjs`: pass.
- One Electron window was opened with `--mode=dev`, port 42913 accepted a listener, then the process was closed and the port was free.

Not checked with a person: false alarms from a real camera, a real switch, or a long reading session. The benchmark above is synthetic.
