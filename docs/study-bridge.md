# StillVoice Study Bridge

Study Bridge lets a student turn a short request into a note in Write, a standalone or linked task in Study, or a Focus timer change. Phone requests can be reviewed and then edited, confirmed, or cancelled on the phone or PC. Discord also has a PC-controlled Instant mode for supported text commands. Exact commands work on the PC with no account, model, or internet. Study Bridge controls StillVoice’s own study tools, not Windows, Cursor, or Terminal.

## Set up the paths you want to demo

**On the PC:** Open **Connect → Study Bridge → Use example request → Preview request**. Review the note, assignment, and ten-minute timer before confirming. **Undo Study capture** removes the note and linked task only if they are unchanged; it does not stop or reset the timer. An existing timer is never restarted by a capture.

**Telegram text or keyboard dictation:** Create a dedicated bot with [BotFather](https://core.telegram.org/bots/features#botfather), then paste its token on the PC under **Connect → Telegram**. Create a Telegram invitation, send the displayed `/pair …` in a private DM to the bot, and approve that sender on the PC. Only that private chat/sender can submit requests. To edit, reply to the matching preview with `/edit` and the corrected request. You can also edit on the PC; if an edit contains content the phone hasn’t seen, approve it on the PC. **Revoke Telegram phone** invalidates the pairing and its controls.

**Telegram voice note:** On the PC, select a trusted `ffmpeg.exe` under **Choose local FFmpeg** and check for **Local English voice transcription is ready**. The Windows build also needs the local Whisper pack (under `resources/whisper` for source runs). Send a short voice note, up to 15 seconds and 512 KiB. Try: “Save this as a Science note: compare evaporation in shade and sunlight. Make it a task and start a ten-minute focus session.” Read the transcript-derived preview before confirming; use `/edit` or submit a typed correction if recognition missed a word. If recognition or the audio setup fails, use text or keyboard dictation.

**USB cable:** Use the default PC-only launch (if LAN pairing is on, choose **Restart with this PC only**). Turn off the PC’s Wi‑Fi and plug in the phone with a data cable. Enable USB tethering, then choose **Connect → USB → Check USB tether → Start USB link**. On the phone, open the displayed `/phone` address, create a pairing code on the PC, and approve the connection. This endpoint serves only Study Bridge controls, not the workspace host API. Use text/touch to test the cable; HTTP browser microphone access is not part of this demo. Apple describes [Windows and hotspot prerequisites](https://support.apple.com/en-us/111785).

For the offline check, turn off other uplinks (including Ethernet and mobile data, if the phone permits leaving its tether interface on), and show that an external page cannot load. Test the same capture on the private tether link. If the phone drops its tether, mark cable-without-internet as unsupported on that phone and demonstrate the **local PC** workflow instead. Telegram over tether is Wi‑Fi-independent, but still online.

## Optional Discord DMs

1. Create a dedicated bot in the [Discord Developer Portal](https://discord.com/developers/applications). Keep its bot token private. On the PC, open **Connect → Discord · phone text and voice**, paste the token, and select **Save Discord token** to save it and start the bot. If the bot is stopped later, select **Start Discord bot**. Wait for **Connected** and note the bot’s username. Keep StillVoice awake, unlocked, and open on the PC.
2. On the phone, open a one-to-one DM with that bot. If Discord doesn’t show the bot, install it in a private setup server that your phone’s Discord account can access: use the **bot** scope without Administrator permissions, then open the bot’s profile in the server and choose **Message**. If Discord blocks the DM, check the phone account’s direct-message settings for the setup server. Do not send Study Bridge requests or pairing codes in a server channel or group DM.
3. On the PC, select **Create Discord invitation**. In the bot’s DM, send the displayed `!pair CODE` before it expires, substituting the code shown on the PC. On the PC, verify the requesting Discord account and select **Approve Discord account**. If it’s not your account, create a new invitation to discard the request. Pairing is separate from Telegram and the browser companion. **Revoke Discord account** removes approval. Stopping the bot or replacing its token also clears the approval.
4. Send a short study request as an ordinary DM. Start in **Review** mode; use **Discord execution mode** on the PC if you want to opt in to Instant for this pairing and app session. The phone cannot change the mode.

### Modes and commands

- **Review (default):** Note, task, and timer requests show a preview before any change. Text navigation such as `Open Study` still opens immediately.
- **Instant:** Exact typed or keyboard-dictated note, task, and Focus commands apply immediately and return a receipt. Native Discord voice messages, `Ask:` requests, and edits still require review. Unrecognized text does not execute.
- Send `!help` for examples, `!mode` to check the current setting, or `!review <request>` to force a preview for one text request. Switching modes clears the current Discord preview and undo control. Stopping the bot, revoking the pairing, replacing the token, or restarting StillVoice resets the mode to Review.

Try `Create a Science task: Review chapter 3` to create just a task, without a blank note. `Save a Science note as a task: Compare evaporation` saves the note and a linked task. `Pause Focus timer` and `Resume Focus timer` work on the existing session; a request to start a timer does not reset one already running.

Use Discord’s **Reply** on the current bot preview with `!edit <full corrected request>`, `!confirm`, or `!cancel`. If the bot asks you to review on the PC, approve there. Reply to the matching bot receipt with `!undo` to remove an unchanged standalone task or unchanged note and linked task. Undo does not stop or reset Focus. Command keywords are case-insensitive, but pairing codes must match exactly. These are literal DM messages, not Discord slash commands.

### Two ways to speak a request

- **Phone keyboard dictation:** Tap Discord’s DM text box, tap the microphone on the phone keyboard, dictate a study command, check or correct the words, and send it as a normal text DM. The phone or keyboard provider handles recognition; there is no additional StillVoice setup. The current Review or Instant setting applies just as if you had typed the text.
- **Native Discord voice note:** On the Windows PC, use **Choose local FFmpeg** to select a trusted `ffmpeg.exe` and verify **Local English voice transcription is ready** in the Discord settings. The local English Whisper pack must also be installed (for a source run, under `resources/whisper`). In the approved bot DM, use Discord’s own voice-message control to record one clip, no longer than 15 seconds and no larger than 512 KiB. Try saying “Open Study” or “Save a Science note: Compare evaporation.” The bot shows the transcript and proposed action; nothing is written or opened until you confirm, even in Instant. Use `!edit` or `!cancel` in a reply to the preview. If recognition fails or the command is unclear, record again or send the corrected text as `!review <request>`. Voice notes cannot run commands like `!confirm` or `!undo`, or invoke `Ask:`. Ordinary audio uploads, other attachments, and calls are not supported.

For better recognition of native Discord voice notes, run `node scripts/Setup-DiscordSpeech.mjs` once on the PC. It installs and verifies the optional 190 MB Whisper Small English model in your user directory. StillVoice shows **Enhanced recognition** when this model is active; without it, Discord uses the bundled Tiny English model. This does not change Telegram, PC dictation, or keyboard dictation. The installer downloads model files only; recognition is local.

### Two-device acceptance on Windows and mobile data

Live Discord testing confirmed pairing, text previews, and that native recordings reach the PC and produce a transcript. Some real timer phrases were misheard with Tiny English; the enhanced model still needs a retest with the same speaker. The Windows acceptance test uses the real desktop and IPC but simulates Discord delivery, CDN downloads, FFmpeg, and Whisper. A separate local check successfully decoded a synthetic Opus clip with real FFmpeg and transcribed “Open Study” with real Whisper. The test checklist below covers the full mobile-data workflow.

1. Keep the Windows PC on its own internet connection, awake, unlocked, and in StillVoice. On a separate phone, turn off Wi‑Fi and use mobile data; don’t tether it to the PC. Keep your existing approved pairing, or create a fresh invitation if unpaired. Record the devices, app versions, and whether the bot was accessible from its Discord profile.
2. Leave the PC in **Review**. Dictate a note-and-task request using the **keyboard** mic, check the text, and send it. Verify the preview arrives before anything changes. Reply with `!edit` to correct it, then use `!confirm` on the replacement preview. Verify one note and one linked task. Reply to the old preview again and check for no duplicate or timer reset.
3. Switch the PC to **Instant** and check `!mode` from the phone. Dictate `Create a Science task: Review chapter 3` using the keyboard mic. Verify one task and no new note, then reply to its receipt with `!undo`. Send `!review Create a Science task: Check the result` and verify it waits; reply with `!cancel` and verify there is no new task.
4. Keep **Instant** on. Use **Discord’s own voice-message button** to record “Open Study.” Verify the transcript and proposed action appear and that the PC stays on its current screen until `!confirm`. Then send a separate native note-capture request and verify it also waits, saving exactly one note when confirmed. Record any transcription or delivery failure, and try the corrected text with `!review`.
5. Revoke the Discord account on the PC. Verify that a new DM or reply to an old preview cannot make a change without new PC approval.

## Optional Command Code help

In **Connect → Command Code**, choose the account’s [Provider or MOAT endpoint](https://commandcode.ai/docs/plans/max), model, and key, then enable cloud help. **Test saved model** checks entitlement with one simple instruction; it never opens or changes anything. Keep exact commands as the default. For a paraphrase, type something like `Ask: Turn my science observation into something to do and set aside ten minutes for it`, and put the note in **Separate note**. In Telegram or Discord, put the note on a second line beginning `Note:`. A model-proposed action is never applied without review. If the provider is unavailable or cannot suggest a valid action, use an exact command or edit on the PC.

The PC keeps tokens and keys in OS-backed storage. Telegram and Discord carry the messages and voice clips you send; bot DMs are **not end-to-end encrypted**. StillVoice decodes and transcribes downloaded Telegram and Discord clips in English on the PC. It downloads native Discord voice clips from Discord’s attachment CDN, does not retain the recording, and does not send audio or transcripts to a model provider. The transcript is included in the Discord preview reply. Discord also carries sender and DM details, invitations, and commands; revoking access on the PC does not delete the conversation. Phone keyboard dictation is handled by the phone or keyboard provider, not by StillVoice. Use invented schoolwork in the exhibit and never send bot tokens in chat or include them in screenshots. A Command Code request sends only the explicit `Ask:` instruction, not the separate note, stored drafts, recordings, or sensors. Keep private details out of the instruction itself. The USB/browser link is local HTTP on the tether, not encrypted. No general-purpose agent is needed for this workflow; any future connector would use the same narrow proposal interface.

## Demo (five minutes)

1. **0:00–0:40 — Question.** “Can I complete a note → assignment → focus workflow with fewer PC keyboard and mouse actions without causing unintended changes?” Explain why this matters when a laptop is not within easy reach.
2. **0:40–2:00 — One request, no PC touches after pairing.** Send the synthetic evaporation prompt, show the preview and destination, then confirm from the phone. Point out the matching note, linked assignment, and 10-minute Focus timer.
3. **2:00–2:45 — Wrong preview.** Propose pausing the timer, but cancel. Show that it is still running. Show Undo for the capture and explain why Undo leaves the timer alone.
4. **2:45–3:40 — Fallback.** Disconnect the internet. Use the USB link if it passed the handset test; otherwise show the same exact request on the PC. Reset the timer between demonstrations.
5. **3:40–5:00 — Evidence and design.** Show the action counts, completion time, unexpected actions, and any failures. Explain the original design choices: explicit review, separate timer commit, undo guard, and a deterministic fallback. Use this evidence to explain what the prototype does and what you have not yet measured.

## Measurement and write-up

**Hypothesis:** Phone approvals reduce PC interactions for this task without creating extra wrong or unintended actions. Count all interactions on both devices; moving work from a PC to a phone is not the same as eliminating it.

- Use the same synthetic assignment and 10-minute timer for all conditions. Use a fresh demo profile or reset the workspace between runs. Start each run with the app awake and any phone path already paired. Record startup/pairing effort separately.
- For three operators, rotate the condition order: manual / exact phone / model-assisted phone; then exact / model / manual; then model / manual / exact. With a single operator, rotate the order across three rounds and disclose that the runs are repeated measurements from one person.
- Start the clock when the operator receives the prompt; stop when the expected note, linked task, and running timer are verified. Count a click, tap, or uninterrupted text-entry action as one interaction. Count corrections, cancellations, wrong/duplicate writes, and network failures separately. For non-completion, keep the run, mark the reason, and exclude it from the median of completed times.
- Record: `operator_or_round,condition,completed,seconds,pc_actions,phone_actions,corrections,unintended_writes,network_failures,transport,notes`. Report participants and runs per condition and the median for completed times. Do not mix the emulator, fixture, and actual-phone results.
- For the write-up, state the problem, hypothesis, method, results, limitations, cost/portability, and next experiment. Bring a simple design notebook explaining your choices and demonstrate a negative test live. Confirm the current edition, sub-theme, and submission format with your school via [NCERT’s exhibition page](https://www.ncert.nic.in/jn-national-science-exhibition.php?ln=en); the [published 2025–26 guidelines](https://www.scertdesmbihar.in/Guideline/2025-26/Complete_Guidelines_2025_26.pdf) are an earlier reference, not a claim about this year’s format.

### Reproduce the engineering checks

```powershell
npm test
npm run build
node tests/pairing-ui.mjs
node tests/voice.electron.mjs --only=study
node tests/study-discord.electron.mjs
node tests/study-workflow.e2e.mjs
node scripts/Bench-StudyProvider.mjs --offline
```

The 16-case offline parser benchmark scored **12 exact, 4 unnecessary clarifications, and 0 wrong or unexpected actions**. The fixtures include four paraphrases and requests that should be refused. To compare both real models on the same fixtures, set `COMMAND_CODE_API_KEY` locally, check each model with `--check --endpoint=provider --model=…` (or `--endpoint=moat`), and then run `node scripts/Bench-StudyProvider.mjs --paid --endpoint=provider`. These requests may be billable; real model quality and latency remain unmeasured without entitlement.

In one automated Windows/Chrome rehearsal (nine fresh runs, three per condition):

- **Manual PC:** 3/3 completed, 17 PC actions, no phone actions, median 1.14 seconds.
- **Exact phone command:** 3/3 completed, no PC actions after pairing, three phone actions, median 2.76 seconds.
- **Phone with a simulated proposal:** 3/3 completed, no PC actions after pairing, five phone actions, median 2.29 seconds.

The script observed no corrections, unintended writes, or network failures on the local connection. It used browser automation and a loopback phone-sized browser, not a physical phone or human participants. Timings include relay polling and fill entire fields at once; they do not measure students’ typing, speaking, or reading speed. The third condition used a fixture, not a live model, so its time says nothing about Command Code’s latency. The counts show what the workflow can eliminate after pairing; the student trial is still needed to evaluate usability.

Record device acceptance separately: Discord DMs over mobile data; approved Telegram text; Telegram voice → transcript preview; duplicate/restart; expired or revoked approval; active timer unchanged; USB with PC Wi‑Fi off; USB with internet unavailable; local PC fallback with internet unavailable. Simulated transport tests do not certify a particular handset, driver, or live bot connection.

## Companion commands

In an approved one-to-one chat only, before the study parser:

- `pet` and `pet <message>`
- `breathe sigh`, `breathe box`, `breathe lake`, `breathe exhale` (`breathe wim` stays on the PC)
- `toomuch`, `quiet`, `stuck`
- `nudges on` and `nudges off`

Discord uses `!`. Telegram uses `/`. A group chat is refused. Voice notes do not run these. They do not control Windows, Terminal, or PC actions. At most 20 companion commands an hour.

