# Companion phase 1 — findings before code

Read on branch `history` at `d7d286b` (working tree clean). The earlier uncommitted attendance and exhibition edits are already in that commit. This note is the map of the current app. Phase 1 code follows it.

StillVoice Workspace is a study desktop. The companion is a study presence inside it. It is not therapy, not a medical device, and not a diagnosis. The consumer art space at stillvoice.life is a separate product. The desktop StillVoice break stays a short break, not care.

## Boot → check-in → mood or Skip → workspace

The splash lives in `index.html` (`#startup`, lines 18–97). The root stays `inert` until the student enters. The prelude shows “StillVoice”, the breath cue, **Continue to check-in**, and the byline **Founded by Hansraj Tiwari** (`index.html` 29–31). The check-in asks “How are you feeling?” with Focused, Overwhelmed, Tired, and Steady, then **Enter workspace** and **Skip check-in** (`index.html` 49–86). The check-in footer repeats the founder credit (`index.html` 94).

`src/bootstrap.js` owns the gate:

- Saved language and reduced motion come from the workspace key (`bootstrap.js` 16–23). Founder lines are localized, then the literal name **Hansraj Tiwari** is put back in a `<strong>` so a translator cannot rewrite it (`bootstrap.js` 28–37, `src/core/shell.mjs` 235).
- The prelude lasts 3000 ms, or 1000 ms when reduced motion is saved or the system asks for it (`src/core/boot-timing.mjs` 1–3, `bootstrap.js` 51–73). **Continue to check-in** skips the wait (`bootstrap.js` 70–73).
- Nothing calls `mount` by itself. `open()` runs only from the check-in submit or **Skip check-in** (`bootstrap.js` 109–130). The phone route is the exception and is not this desktop (`bootstrap.js` 142).
- After 20 seconds the status becomes “Take your time. StillVoice is still opening.” (`bootstrap.js` 132–135, `shell.mjs` 178).
- `ready()` lifts `inert` off `#root` and removes the splash (`bootstrap.js` 95–107). `src/main.jsx` `mount` (lines 10–21) renders `App` only after that callback.

About PC shows the founder as the literal row value `Hansraj Tiwari` (`src/Studio.jsx` 163–171). Settings shows the same credit (`src/App.jsx` 1015).

## Trusted IPC and safeStorage

`desktop/main.mjs` `trustedSender` (103–109) allows a message only when the sender is the app window’s webContents, the main frame (same routing id and process id), and `sameAppOrigin` matches the local origin (`desktop/policy.mjs` 1–8).

The attendance kiosk is a second window. `kioskSender` (111–117) is the same shape of check for that window. Staff IPC `stillvoice:attendance` requires `trustedSender` and passes role `staff` (`main.mjs` 443–448). Kiosk IPC `stillvoice:attendance:kiosk` requires `kioskSender` and passes role `kiosk` (`main.mjs` 450–451). The host then refuses staff calls to begin/frame/cancel and kiosk calls to everything else (`desktop/attendance-host.mjs` 137–139).

`preload.cjs` exposes `globalThis.stillvoiceDesktop`. There is no `companion` channel yet.

safeStorage today:

- Study Bridge tokens: `desktop/study-settings.mjs` 12–19. Encryption is refused when `isEncryptionAvailable()` is false, and on Linux when the backend is `basic_text`. The secret is `encryptString` → base64. Decrypt failures become an empty string.
- Attendance templates and personal portraits use the same availability check (`attendance-host.mjs` 55–56) and `encryptString` (`attendance-host.mjs` 219, and the people-store encrypt nearby). The saved file must not contain the plaintext word `vector` (asserted in `tests/attendance-host.test.mjs`).

The companion channel should copy that sender split and that encryption rule. Memory text must not fall back to plaintext. The kiosk window must not be given the channel in its preload, and the handler must deny `kioskSender` even if a message arrives.

## What a workspace backup includes

`src/core/backup.mjs` `buildBackup` (74–88) writes the workspace state, journal, and the file groups `documents`, `recordings`, and `wallpapers` (`backup.mjs` 6). Recordings are included only when `includeRecordings` is true (`backup.mjs` 77, checkbox in `src/tools/WorkspaceBackup.jsx` 72–73). The cap is 64 MB.

There is no denylist inside `backup.mjs` for face templates. They never enter the backup because they live in `userData/attendance.json`, which `buildBackup` does not read. Class CSV export is a separate path and is already required to omit photos and templates. The phone view, overlay model (`App.jsx` publishOverlay around 1083), and Study Bridge payloads must not gain companion memory text.

A companion profile can be added as an optional `data.companion` object on workspace backups only. Subject backups should omit it. Memories stay out unless a new checkbox is on, and even then the backup should carry the sealed blobs, not plaintext.

## Tests that touch boot, the taskbar, Settings, or About

These must keep passing without edits:

- `tests/boot-timing.test.mjs` — 3000 ms and 1000 ms.
- `tests/workspace.e2e.mjs`
  - `finishBoot` (38–46) clicks **Enter workspace** or **Skip check-in** and waits until `#startup` is gone and the taskbar exists.
  - Continue to check-in moves focus to “How are you feeling?” (144–146).
  - Closing Write removes the taskbar button named Write (211–212). The button’s accessible name stays the app name; **Close Write** is the sibling `.pin-close` (`App.jsx` 1194–1202).
  - Boot credit is exactly `Founded by Hansraj Tiwari` (1066). Enter stays disabled until a mood is chosen (1069).
  - About PC shows `Hansraj Tiwari`, `Founder`, and `Founder of StillVoice Workspace` (1148–1152).
  - Taskbar button texts start `Start`, `Study`, `Write`, `Quill`, `Quick settings` (1110).
  - Settings is an app window. Closing it removes that taskbar button (227–238).
  - Odia skip label `ଏହି ପଦକ୍ଷେପ ଛାଡ଼ନ୍ତୁ` (1357–1358).
- `tests/founder-credit.e2e.mjs` — Hindi and Odia founder strings (9–11), boot byline (36–37), Settings credit (49), About row (50–52). This run uses Vite, not Electron, so `stillvoiceDesktop` is absent.
- Electron boots that click **Skip check-in** and then **Start**: `tests/attendance.electron.mjs` (32–34), `tests/affect-checker.electron.mjs` (21–28), `tests/terminal.electron.mjs`, `tests/voice.electron.mjs`, `tests/overlay.electron.mjs`, `tests/release.electron.mjs`, `tests/study-discord.electron.mjs`.
- `tests/attendance.electron.mjs` — **Add student** must not open a camera (44–47). F6 in Terminal must still focus **Return to workspace** (`tests/terminal.electron.mjs` 129–130, `src/tools/useTerminalSession.js` 114–117).

`npm test` is `node --test tests/*.test.mjs`. `npm run test:e2e` is `tests/workspace.e2e.mjs` against `dist/`. A new `tests/companion.e2e.mjs` is not picked up by `npm test`.

## How the shell can host a companion without breaking those tests

- The taskbar is `<nav aria-label="Taskbar">` (`App.jsx` 1191–1213). The companion must be outside that nav. `runningApps` stays capped at 8 (`App.jsx` 463). The companion is not an app id in `src/core/workspace.mjs`.
- F6 today is only the terminal escape hatch. A workspace-control cycle may add `data-workspace-control` stops, including the companion, but must ignore events whose target is inside `.xterm` or a text field.
- Dwell selection is `elementFromPoint` → `[data-gesture]` (`src/camera/useCamera.js` 55–57). Companion controls in the workspace can use that attribute. The splash runs before the camera hook, so a boot-only picker cannot honestly claim camera dwell yet.
- Focus Lock is `focusLocked` (`App.jsx` 369–380 and the Ctrl+\ path at 428–430). Private check-in is open only while `usePrivateCheckIn`’s `open` is true, and only if `privateCheckInAvailable` returns true (`src/support/usePrivateCheckIn.js` 22–30). Affect Check is the `affect` app. The kiosk is `status().kiosk` (`attendance-host.mjs` 76).
- Quiet View is `appearance.quiet`. Do not disturb is `preferences.dnd` (`App.jsx` 1018–1021). Private-check-in reminders already treat those as “stop the nudge.” The companion should fold the same way.
- Drafts persist on each edit (`editDocument` in `src/core/workspace.mjs`). A companion reaction must not fire per keystroke. A finished moment is a blur after the draft text changed, a task `completed` edge, a focus phase that reaches `finished`, or leaving the StillVoice break (`focusAction` tick at `workspace.mjs` 69–74, `resume` in `App.jsx` 766–768).
- Face memory stays in Attendance (`src/attendance/FaceGreeting.jsx`). The younger-self picker must not call `getUserMedia` or read `people[]` or class templates.

## Risks and the choice they force

1. A splash step that waits after **Skip check-in** before `mount()` will fail every Electron test that treats Skip as the door to the taskbar, and `finishBoot` in `workspace.e2e.mjs`. Those tests are required to pass unchanged. The question is therefore a corner card after the workspace is already up. It does not cover the taskbar, does not take focus on its own, and does not use a full-screen blocker. **Not now** is stored so the card does not return by itself. Later boots only add a two-second line and a **Change companion** control on the existing splash.
2. Browser e2e has no `stillvoiceDesktop`. The card and the Settings section render only when `companion` exists, so today’s Playwright workspace run stays on the old boot.
3. `userData/companion.json` is one file for the OS user, not one file per recovery profile. Restoring a workspace backup can replace the profile. Restoring must not wipe memories when the backup left them out, and must not accept plaintext memory text.
4. safeStorage may be unavailable. Profile choices can still be saved. Memories stay off, with the reason on screen.
5. Hindi and Odia lines below need a native-speaker check. They were written for this phase, not copied from a reviewed translation.
6. Welcome-back and the ten-minute line gap depend on timestamps in `companion.json`. A status poll must not refresh `lastSeen` or the gap never opens.
7. Focus Lock is often on while a focus block ends. The dock hides, and the growth mark is stored without a line until the student is out of that view.
8. Terminal F6 must keep landing on **Return to workspace**.

## Native-speaker TODO

Please have a Hindi speaker and an Odia speaker read `src/companion/lines/hi.json` and `src/companion/lines/or.json`, plus the Hindi and Odia strings in `src/companion/copy.mjs`. Every line in those files is unchecked. English lines are the voice source. The younger-self lines should sound like “you, a little earlier,” not like a teacher and not like a clinic.

Keys to hear aloud: `greet`, `welcome-back`, `focus-start`, `focus-done`, `draft-saved`, `task-done`, `goodnight`, `here`, for both `pet` and `younger`.
