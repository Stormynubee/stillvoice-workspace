# Companion phase 5 — findings before PC control

Baseline before this phase, branch `companion` at `1afebbe`: `npm test` — 257 pass, 0 fail.

The .NET 8 SDK is **not installed** on this PC (`dotnet` reports no SDKs). SysBridge was not rebuilt. The C# protocol changes are in the tree and are **not compile-checked**. xUnit tests and `npm run make` are not verified.

## Protocol shape

Existing requests are one JSON line:

`{"v":1,"id":"...","command":"ping"}` or `{"v":1,"id":"...","command":"launch-app","args":{"id":"..."}}`.

`SysBridge/BridgeProtocol.cs` `Parse` (about line 59) accepts only version **1**. A version 2 ping is already rejected by `tests/sysbridge/Program.cs` (the line that feeds `{"v":2,"id":"x","command":"ping"}`). New companion commands use version **2**. Old commands stay on version 1. Replies stay `{ v, id, ok, data|error }`. Events stay `{ v, event, data }`.

Node framing is `desktop/sysbridge.mjs`: 512 KiB cap (line 8), heartbeat 1000 ms, default timeout 3500 ms, startup timeout separate from the command timeout (lines 24–26). The overlay supervisor’s command set is unchanged. Companion PC control uses its own client so a new command cannot be sent on the overlay channel by accident.

`telemetry-status` is `SysBridge/Telemetry.cs` and returns exactly `{ connected: false, state: "device-contract-required" }`. That file is not edited.

## How commands are dispatched

`desktop/overlay-windows.mjs` starts SysBridge with `--overlay`. `Program.cs` `CommandAsync` (about line 235) handles ping, list-apps, list-windows, telemetry-status, recover, and arm without requiring the overlay to be intercepting. `launch-app`, `activate-window`, and `disconnect` return `overlay-disabled` until the session is intercepting.

`--probe` answers ping, list-apps, list-windows, and telemetry-status, and refuses everything else with `overlay-disabled`. Showcase mode (`scripts/Showcase.Common.ps1`, `Test-Showcase.ps1`) is a separate demo account and policy hive. It is not a general PC-control mode. Overlay hotkeys stay: Win opens Start, Win+L asks for the lock screen, and the watchdog can restore Explorer. Tier 3 sign-out and shut down stay hidden while overlay mode is on.

Without `SysBridge.exe`, Electron can still open an allowlisted `ms-settings:` URI (`desktop/main.mjs` about line 49), a known folder, or an https URL. Everything else tells the student that PC control needs SysBridge.

## Risks

- Window titles are personal. They stay off unless the student turns on “Show window titles”.
- Typing into another app can hit a password box. The action is Tier 2, the text is shown first, and a password or elevated window is refused.
- A model must not be able to add a command by writing extra JSON keys. The registry rejects unknown ids and extra keys.
- Hands off has to cancel a power countdown immediately.
- The C# side re-checks every argument. Node is not trusted. This copy is not compiled here.

## Manual checklist

Not run on the live desktop. The .NET SDK is missing, so SysBridge.exe was not rebuilt, and these steps were not driven against Notepad:

- Open Notepad by voice.
- Snap it left.
- Volume down, then Undo.
- Type a reviewed sentence into Notepad.
- Refuse a password box.
- Screenshot preview.
- Lock, then Cancel during the countdown.
- Hands off.

The preview card, the countdown, and Hands off were exercised in the browser test with invented window names (Notepad and Reader). No real window was moved.

## Gate

- `npm test`: 266 pass, 0 fail. Baseline before this phase was 257 pass.
- `npm run test:e2e`: pass.
- `node tests/companion.e2e.mjs`: pass, including the preview card, the lock countdown, and Hands off.
- `node --test tests/attendance-host.test.mjs`: 2 pass.
- `node --test tests/attendance.electron.mjs`: pass. Add student still does not open the camera.
- `node tests/study-discord.electron.mjs`: pass.
- `scripts/Test-Showcase.ps1`: not runnable here. It stops because this Windows sign-in is not the showcase demo account.
- One Electron window was opened with `--mode=dev`. Port 42913 opened, then the process was closed and the port was free.
- SysBridge was not rebuilt. No .NET 8 SDK is installed.
