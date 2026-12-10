# Companion phase 2 — findings before the brain

Baseline on `companion` at `eb4abe4`, re-run before this phase: `npm test` — 227 pass, 0 fail. Nothing was red.

## How Command Code stores its key and calls the provider

`desktop/study-settings.mjs` keeps one file, `userData/study-bridge.json`. `encrypt()` uses `safeStorage.encryptString` and stores base64. It refuses to encrypt when secure storage is unavailable, including Linux `basic_text` (lines 12–19). `decrypt(field)` returns `''` on failure (lines 21–24).

The Command Code key is the field `providerKey`. `desktop/study-bridge-host.mjs` `action('provider')` (lines 228–236) encrypts a new key or keeps the existing ciphertext. It does not return the key. `status()` exposes only `providerConfigured` (line 142). `interpret()` decrypts `providerKey` in the main process and passes it to `createStudyProvider().propose()` (lines 102–117).

`desktop/study-provider.mjs` posts once to a fixed map:

- `provider` → `https://api.commandcode.ai/provider/v1/chat/completions`
- `moat` → `https://api.commandcode.ai/inference/v1/chat/completions`

The body is OpenAI-style chat completions: `model`, `max_tokens`, `messages` (system prompt plus the Ask instruction), `Authorization: Bearer`, no retries (lines 132–194). Models are frozen to `minimax/minimax-m4` and `minimax/minimax-m3.1-flash`.

`src/core/study-bridge.mjs` (lines 221–241) sends only the `Ask:` instruction to `propose`. A separate note stays out of the model call. Exact commands never call the provider. Phase 2 must not change that path and must not copy `providerKey` into a second file. The companion reads the same settings object.

Renderer CSP in `desktop/main.mjs` (lines 29–44) is `connect-src 'self' https:`. The external origin allowlist for navigation is only `https://stillvoice.life` (line 46). Companion calls stay in the main process. The renderer CSP is not widened.

## What Phase 1 shipped, against its spec

Shipped in `src/companion/`, `desktop/companion-store.mjs`, and the `stillvoice:companion` IPC channel:

- A corner card after the workspace is already open, not a splash gate. That was deliberate so Skip check-in still reaches the taskbar (`docs/companion/phase1-findings.md`).
- Pet or younger self, scripted line banks, Memory jar, quiet, mute, off, growth marks, sealed memories, backup exclusion unless the student ticks memories.
- Trusted-sender gate. The kiosk is denied.
- No model, no provider, no safety card, no “OK to use with AI” flag. Memories have no `aiOk` field yet.
- Hindi and Odia lines are still awaiting a native-speaker pass.

Phase 2 adds the brain beside that. It does not replace the scripted bank. Off remains the default.

## Reuse

- Command Code key, endpoint, and model: `study-settings` decrypt plus the existing URL map. A companion chat is a different body. It must not go through `propose()`, because that parser only accepts study actions.
- Encryption pattern: the same `safeStorage` rules as study settings and the companion store. Companion-only keys (OpenAI-compatible, Anthropic, Gemini) live in `userData/companion-brain.json`, not in `companion.json` and not in workspace backups.
- IPC: `companionSenderAllowed` in `src/companion/schema.mjs`. New brain actions use that check. The renderer receives `keySaved`, never the secret.
- Lines and questions: human JSON, same idea as `src/companion/lines/`.
- Answer input: a normal field, three quick replies, the existing `GestureKeyboard` with a local buffer so the draft is not edited, and `SpeechRecognition` when the browser has it. `useDictation` writes into the Write draft, so it is not reused for companion answers.
- Focus finished and good night already exist as companion moments. An unprompted question can hook those without a new detector.

## API shapes checked online this session

- Anthropic Messages: `POST https://api.anthropic.com/v1/messages`, `Authorization: Bearer`, `anthropic-version: 2026-10-21`. Opened https://platform.claude.com/docs/en/api/messages and the models overview. Current ids on that page include `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`. The user can type an id. `listModels` calls the API when a key exists.
- Gemini: `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` with `contents` and `systemInstruction`. List: `GET /v1beta/models`. Opened the generateContent and list-models references. The key goes in `x-goog-api-key`, not the URL.
- Ollama: `POST http://127.0.0.1:11434/api/chat` with `stream: false`. Opened https://docs.ollama.com/api/chat. No key. LM Studio is the OpenAI-compatible loopback at `http://127.0.0.1:1234/v1`.
- OpenAI-compatible cloud hosts that will be allowlisted: `api.openai.com`, `openrouter.ai`, `api.groq.com`, `api.together.xyz`, `api.deepseek.com`, plus Command Code and the two local loopback origins. Any other host is refused. Loopback is allowed so a test server and LM Studio can run. Redirects are errors.

## Helplines checked

Opened https://telemanas.mohfw.gov.in/home on 10 Dec 2026. The page shows toll-free **14416** and **1-800 891 4416**. Emergency **112** is the number on the education ministry student-support table (fetched in this session’s search of https://ntf.education.gov.in/student-support-resources/). The safety card uses those three and says this is not a monitored crisis service.

## Risks

- A second copy of the Command Code key would drift from Connect. Do not write `providerKey` from the companion.
- Renderer CSP already allows `https:` from the page. The brain must not add a renderer fetch helper that uses the key.
- Error strings and “What the AI sees” can echo headers. Redact `Authorization` and known secrets before anything is returned.
- Unprompted questions must not cover the dock button or take focus, or the Phase 1 keyboard e2e will tab into them.
- Memory text marked for AI is still personal. Default remains off. At most five entries, and only the text.
- The safety list will miss paraphrases. A match must still skip the model, skip storage, and skip logs. A counter is the only record.
- Hindi and Odia questions and safety phrases need a native-speaker pass, same as the Phase 1 lines.
- Study Bridge `Ask:` stays on its own 10-second, no-retry client. The companion’s 20-second retry policy is separate and must not be copied back into `study-provider.mjs`.
