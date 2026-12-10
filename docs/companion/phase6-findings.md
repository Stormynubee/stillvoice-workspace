# Phase 6 findings

## How a DM moves

- Discord `desktop/study-discord.mjs` `incoming` drops guilds, bots, and mixed voice-plus-text. `queue` keeps the approved owner only.
- `handle` checks freshness, then pairing. Voice notes transcribe and become a study request with `execution: 'voice'`. They always preview. `!confirm` from a transcript is rejected.
- Text `!help` and `!mode` return before the parser. Other `!` text hits `companionChatCommand` in `src/companion/chat/commands.mjs` before `!edit|confirm|cancel|undo`. A null result leaves those commands on the old path.
- Everything else becomes `typedStudyRequest`, then `studyRequest`, then `dispatch` in `src/core/study-bridge.mjs`. Review stores a preview. Instant applies exact non-voice text. The reply is a preview or a receipt. `!undo` works only as a reply to that receipt.
- Telegram `desktop/study-telegram.mjs` `routeText` does the same companion check before `parseCommand`. Voice stays on `routeVoice` and is not a companion command.

## Hook before parseStudyInput

- Keep the companion matcher where it is. `!confirm` and `/edit` return null, so `parseStudyInput` is not called for them and its results stay the same.
- New work should return from that hook, or build an explicit `study` action the parser does not invent. Do not add phrases to `parseStudyInput`.

## USB routes

- `desktop/study-usb.mjs` serves the static server with `companionOnly: true`.
- The allowlist is `COMPANION_ROUTES` in `server/index.mjs`. It currently includes `/phone`, `/phone/companion`, `/companion-sw.js`, `/landscape.png`, phone join/sync/command/disconnect, and `/assets/`. Anything else is 404.
- `/phone` and `/phone/companion` both rewrite to `index.html`.

## Phone authentication

- Same pairing as `/phone`: `phone/join` with the code, host approval, then `phone/sync` with the bearer phone token (`server/pairing.mjs`).
- The companion page does not call sync yet. It can render a local default. It must not receive memories, drafts, tasks, check-ins, attendance, or the action log.

## Risks

- Quiet and stuck are text only. They do not yet apply Low-stim or a Study Bridge preview.
- The service worker is not registered. No manifest is linked for this route. No `GET /phone/companion/state`.
- Chat AI is a flag on a pure function. It is not the Phase 2 safety check, and it does not call a model.
- A voice transcript is never passed to the companion matcher, so a spoken `pet` still goes to the study parser.
- Revoke clears the pairing owner. It does not yet have a separate nudge queue to stop.
- Phone and chat must not gain a path to `pc-action`, Terminal, or Windows.

## Baseline before this phase's remaining work

- Recorded on `d054bce` in this session, before the files below were extended: `npm test` 270 pass / 0 fail; `npm run test:e2e` pass; attendance host 2 pass; attendance electron pass; Discord electron pass; companion end-to-end pass.
