# Companion handoff

Branch `companion`. Author Hansraj Tiwari. Do not merge or force-push `master` or `history`.

## Built

- Phase 1: local companion, dock, memory jar, off switch. Commit `eb4abe4`.
- Phase 2: optional brain, off until a key is saved, safety card, limited payload. Commit `bc77a1b`.
- Phase 3: stuck helper, off until noticing is on. Commit `7809d94`.
- Phase 4: calm kit, Low-stim, calm breathing, energise breathing only on the PC behind two confirmations. Commits `96367bc`, `1afebbe`.
- Phase 5: approval-gated PC help. New commands use protocol version 2. Overlay channel was not given those commands. Commit `752aacd`.
- Phase 6: `/phone/companion`, service worker, USB allowlist, Discord `!` and Telegram `/` companion commands before the study parser, scripted replies, optional PC chat toggle, Low-stim with undo. Commits `c4aa3df`, `e74632b`.

## Part B, not done

- Deleting every companion file. Forget memories exists. A full delete does not.
- 200% scaling, a full keyboard-only pass, and a full switch-only pass.
- Showcase hotkeys. The demo account was not signed in.
- Speed budget: boot, idle CPU, and memory were not measured.
- A fresh batch of 50 hostile model payloads and 50 hostile chat messages was not run as its own check.
- Exhibition PDFs were not rebuilt, so printed page counts were not measured.
- Kokoro and Piper voices were not installed. SysBridge was not rebuilt. No .NET 8 SDK was on this PC.
- Phone “I’m stuck” shows a count. It does not yet send the three Study Bridge actions.
- No human calm-audio file is shipped. The phone uses on-screen captions.

## Last tests

- This wrap-up: `tests/companion-messaging.test.mjs` and `tests/companion-chat.test.mjs` together, 9 pass, 0 fail. Practice lines still parse.
- `node tests/companion-phone.e2e.mjs`: pass. Offline reload worked. No energise button.
- `node tests/study-discord.electron.mjs`: pass, including `!help` and `!pet`.
- Earlier the same day, before the small boot fix: `npm test` 276 pass, 0 fail.
- Not re-run after that boot fix: full `npm test`, `npm run test:e2e`, attendance host, attendance electron, and `tests/companion.e2e.mjs`.

## Known bug that was fixed

- The desktop showed “StillVoice could not open” because a Node `Buffer` was pulled into the window bundle. The image bytes are now a plain string, and `Buffer` is used only in the Discord main process. The window was restarted and Skip check-in worked.

## Design pass, phase 1

- Tokens: `src/companion/tokens.css` (`--cmp-*`), imported by `companion.css`. Text pairs pass WCAG AA (ink 11.5:1, soft ink 7:1, white on forest 7.9:1).
- Figures: `src/companion/Figure.jsx` plus `src/companion/figure/` (pets, younger self, face, growth marks). Seven species, five moods (`moodOf` in `schema.mjs`: resting → calm, listening → listening, cheering-quietly → glad, asleep / quiet / sleeping → sleepy, a waiting question → curious). Motion is CSS transforms under `prefers-reduced-motion: no-preference` and `.desktop:not(.reduce-motion)` only.
- Younger self: 7 hair styles, 4 outfits (`outfit`, default `tee` for old files), 8 skin tones, glasses, book / kite / pencil.
- Painted art: `public/companion/*.webp`, made with an image model, credited in the editor as “Illustrations made with AI.” Not used on the phone page yet.
- Browser harness (dev only, not a build input): `npx vite --host 0.0.0.0 --port 3000`, then open `/companion-preview.html`. It installs an in-memory fake bridge from `src/preview/fakeBridge.js`. To allow a remote preview host, set `STILLVOICE_PREVIEW_HOSTS` (comma list) before starting Vite.

## Open questions

- Version bump to 0.9.0?
- Merge `companion` into `history`?
- Hindi and Odia lines still need a native reader.

## Run on Windows

- One instance. Port 42913.
- From the repo: `npm start` (builds, then opens Electron).
- If a build is already current: `node_modules\electron\dist\electron.exe . --mode=dev`
- Phone page on that PC: `http://127.0.0.1:42913/phone/companion`

## Not verified

- A real phone, a live Discord bot, a live Telegram bot.
- Native Hindi or Odia.
- Real switch or gaze users.
- The manual Notepad, volume, password-box, and lock checklist.
