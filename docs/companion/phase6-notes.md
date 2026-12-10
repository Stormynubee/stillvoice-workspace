# Phase 6 notes

- Chat commands are decided before the study parser: Discord `desktop/study-discord.mjs` inside the `text.startsWith('!')` branch (before `!edit`), Telegram `desktop/study-telegram.mjs` `routeText` before `parseCommand`.
- The matcher is `src/companion/chat/commands.mjs` `companionChatCommand`. `!confirm` and `/edit` return null so the old parser is unchanged.
- Voice notes stay on the Discord voice branch (`event.voice`) and never call the companion matcher.
- USB allowlist is `COMPANION_ROUTES` in `server/index.mjs:12`. Companion-only mode 404s anything else except `/assets/` (`server/index.mjs:110`).
- `/phone` and `/phone/companion` both serve `index.html` (`server/index.mjs` pathname rewrite).
- The phone page uses the same pairing token as `/phone` (`server/pairing.mjs` `phone/join` then `phone/sync`). The companion view keeps only name, form, palette, growth, and language.
- Group chats are refused by the matcher. PC action ids are not produced.
