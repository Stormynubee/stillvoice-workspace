# StillVoice Workspace

StillVoice Workspace is a Windows study desktop with input choices for students who find sustained typing or writing painful. The main workflow is to start an assignment, write with the available input, take a quiet break, then return to the same draft and selection.

## Open the workspace

Run `StillVoice-Workspace-Setup.exe` on Windows x64. A three-second boot animation leads into the mood check-in. Use **Continue to check-in** to advance sooner. Reduced-motion startup uses a one-second still screen. The boot screen and Settings show the version. Use **Settings → Enter full screen** or F11 for the exhibition view. Escape returns to windowed mode.

- **Write** saves drafts on the device. Choose the grouped keyboard for dwell typing or use the dictation control for longer passages. The Windows build uses bundled English speech recognition.
- **Accessible typing** lives in **Write → Gesture keyboard**. **Large groups** gives head or hand dwell users larger targets. **Full keyboard** exposes letters in one step. **Switch scan** highlights a group and then a key. Use Space, Enter, or a switch mapped to either key. With Hand or Face motion input enabled in Camera, select **Use camera switch**, choose a direction you can comfortably repeat, and start from center. Pause scanning with its on-screen control or Escape.
- The keyboard supports English, Hindi, and Odia. Suggestions use starter phrases and words from recent local drafts. Choose a suggestion to complete the word at the caret, or use a quick phrase. **Typing Practice** measures grapheme-based speed, accuracy and on-screen selections separately from your drafts.
- **Camera** can select a built-in or USB camera. Choose **Hand** or **Face** to preview its local mesh. Recenter, then select **Enable motion input**. A short hand or head movement moves the pointer. Rest it over a supported control to select. Use the arrows in the window title bar to scroll. **Save snapshot** downloads the current frame as a PNG.
- **Connect** can open a local invitation for a phone or another PC on the same network. Select **Restart with LAN pairing**, then create and share an invitation. Approve the device on the PC. Revoke it from the same screen. Browser setup and network options are below.
- **StillVoice** includes breathing, a short guided session, audio, an original poem and a lakeshore scene. **Resume workspace** restores the original draft when launched from Write.
- **Focus** includes a Pomodoro timer with configurable work and break lengths. **Cirrus** can open apps, suggest study steps or a flashcard, and read draft text using an available local voice. Draft or task changes from Cirrus require approval.
- **Start → School tools** contains Class Roster, Attendance, Assignments, Timetable, Gradebook, Noticeboard, and Resources. Use Class Roster first to populate attendance and grades. Teachers can create and review assignments, and students can attach a workspace draft. The school records and both assignment views are local to this workspace.
- **Clock** shows the local time and date and runs a stopwatch and alarms. Leave the workspace running for on-time alarms. The date and bell on the taskbar open the notification panel for alarms, due assignments, classes and announcements.
- **Quick settings** controls workspace brightness and volume and opens the Windows Wi-Fi, Bluetooth, and display settings. The brightness slider dims the workspace window. Change language, pin apps, or adjust taskbar alignment and motion in **Settings**. Hindi and Odia cover the boot flow, shell and new school tools.
- **Start → Power** offers Sleep, Restart and Shut down for the workspace. Restart plays the loading sequence in the same window. Press **Ctrl+.** with the workspace window focused to wake from the black shutdown screen. Sleep can also wake from its on-screen button.
- **Right-click the desktop** to Refresh, Personalize, or open display settings. Personalize includes nine built-in wallpapers, an image picker, wallpaper fit, and accent colors. **Right-click the taskbar** for alignment, animation, clock visibility and a shortcut to taskbar settings. Use **Shift+F10** when either area has keyboard focus. Personalize and taskbar settings are also available directly in Quick Settings.
- **Modes** changes the current session’s tool, palette and display settings. **Reset Room** offers five self-paced grounding prompts and saves a small next step locally. The design draws on the [WHO stress guide](https://www.who.int/publications/i/item/9789240003927) and the [NHS breathing guide](https://www.nhs.uk/mental-health/self-help/guides-tools-and-activities/breathing-exercises-for-stress/).
- **Focus Lock** uses full-screen kiosk display inside the Windows app. Use **Ctrl+\** to toggle it, or **Escape** or **Exit Focus Lock** to leave. **Ctrl+Shift+Space** reliably opens workspace Start. StillVoice responds to the Windows key only when Windows passes it to the app. [Windows Keyboard Filter requirements](https://learn.microsoft.com/en-us/windows/configuration/keyboard-filter/)
- **Guide** explains dwell and directional Hand and Face controls. Turn on motion input, enable directional shortcuts, pause at center, and hold a direction. The Guide records practice moves locally. The on-screen buttons provide the same actions. [W3C pointer gesture guidance](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures)
- **Browser** searches the web and opens public HTTPS pages inside the Windows app. It uses a separate in-memory browser session with site permissions, pop-ups and downloads disabled. **About PC** shows the workspace version, Windows build, architecture, processors and memory. [Electron remote content guidance](https://www.electronjs.org/docs/latest/tutorial/security/)

## Develop and run

```powershell
npm ci
npm test
npm run build
npm run serve -- --host 127.0.0.1 --port 3000
```

For a Windows app window, run `npm start`. With the .NET 8 SDK installed on Windows x64, use `npm run make` to publish SysBridge and build the unpacked app and Squirrel installer under `out\v0.7.0`. Run the browser checks with `npm run test:e2e`, `node tests/tools.e2e.mjs`, `node tests/camera.e2e.mjs` and `node tests/pairing-ui.mjs` with Chrome installed.

For phone access from the browser build, close the loopback server and start `npm run serve -- --host 0.0.0.0 --port 3000` on a trusted local network. Open the workspace on the PC at `http://localhost:3000/`, then go to Connect and approve the device. The second device may need access through the existing Windows firewall. The server also accepts `--hostname NAME --tls-cert FILE --tls-key FILE` for a certificate the devices trust. The phone's default controller uses touch and typed text. Audio and camera permissions in a browser depend on its secure origin and browser settings. The Windows and browser versions use separate local storage.

## Showcase & Recovery

Use the unpacked Windows x64 v0.7.0 showcase bundle and a separate standard local account. Close other StillVoice copies before first demo sign-in. The resident demo session keeps port `42913`.

1. Extract `StillVoice-Workspace-Showcase-v0.7.0.zip`. Open elevated 64-bit Windows PowerShell in the extracted directory and run the install command. Omit `-CreateAccount` to use an existing standard local demo account.

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Install-Showcase.ps1 -AccountName StillVoiceDemo -CreateAccount
   ```

2. Sign in manually as `StillVoiceDemo` and run the profile command from ordinary PowerShell. This sets the demo wallpaper, icon and lock preferences and creates the **Rollback StillVoice Showcase** shortcut. Sign out and back in to load the settings and start the overlay.

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:ProgramFiles\StillVoice Showcase\0.7.0\scripts\Install-Showcase.ps1" -ConfigureProfile
   ```

3. Open PowerShell or Terminal from the StillVoice launcher and run the rehearsal helper. Use a second device or a recording to time each switch from the request to a usable Windows account picker. Track account selection and authentication separately. Keep notes through demo sign-outs and reopen the helper to record the results.

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:ProgramFiles\StillVoice Showcase\0.7.0\scripts\Test-Showcase.ps1"
   ```

### Showcase controls

- **Win** opens StillVoice Start. **Alt+Tab** and **Win+Tab** open the live switcher.
- **Win+L** opens the StillVoice lock screen. **Ctrl+Alt+Delete** opens Windows Security.
- **Ctrl+Alt+Shift+W** and **Quick Settings → Switch to Windows** disconnect the demo session. Select your original account in Windows. Return to the demo account to resume StillVoice.
- **Ctrl+Alt+Shift+Backspace** runs panic recovery and restores Explorer. Sign out and back into the demo account to start a fresh overlay.

Maximize a native app, then open Start and Quick Settings from the dock. Test panic and sign out and back in. For crash recovery, open Task Manager Details with the **Command line** column visible and end the demo `SysBridge.exe` process marked `--overlay`. The `--watchdog` process should restore Explorer and the saved work area.

### Rollback

Run this in elevated PowerShell from your original account, or use the installed rollback shortcut after panic and approve Windows elevation.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:ProgramFiles\StillVoice Showcase\0.7.0\scripts\Rollback-Showcase.ps1"
```

Rollback disables the demo task first, closes the overlay so RecoveryWatchdog can restore Explorer and the saved work area, resets the demo lock and icon settings, and restores the wallpaper backup. Sign out and back in to apply the Explorer preferences or to recover if the desktop is still hidden. The account and workspace files are retained.

### Optional power-on demonstration

After manual rehearsal and rollback pass, reinstall the demo task, prepare its profile again, and confirm a manual demo sign-in. Then run Microsoft's `Autologon64.exe` separately, enter the demo credentials in its dialog, and select **Enable**. Hold **Shift** before automatic sign-in to bypass it for that boot. To undo it, select **Disable** in Autologon before running showcase rollback. Windows stores the demo password as an LSA secret that a local administrator can retrieve. [Microsoft Sysinternals Autologon](https://learn.microsoft.com/en-us/sysinternals/downloads/autologon)

## Bundled assets

- Face and hand landmarks use Google's MediaPipe Tasks Vision models and WebAssembly runtime. The files are bundled for local inference.
- Windows x64 transcription uses the CPU build of whisper.cpp and the quantized `tiny.en` model. The runtime license is in `resources/whisper`.
- PDF rendering uses Mozilla PDF.js. The preview image and poem were created for this prototype.

Cirrus runs a limited local command set. Notes and lab trials are stored locally and can be exported. The prototype focuses on access and study support for people with symptoms that affect writing. Trials with students, physical cameras, switches and phones should record the specific device and input used.

### Accessible typing research

- [OptiKey selection and prediction guides](https://github.com/OptiKey/OptiKey/wiki) describe dwell, assistive switches, word completion and next-word prediction. StillVoice implements these interactions in the existing editor, with explicit selection and Undo.
- [Intel ACAT](https://github.com/intel/acat) documents configurable input actuators and timed scanning panels. StillVoice uses a staged group-to-key scanner with adjustable timing, a deliberate camera switch, and a keyboard or USB-switch equivalent.
- [Dasher Web](https://github.com/dasher-project/dasher-web) shows how prediction can reduce the distance to likely letters and documents live typing-rate feedback. StillVoice prioritizes plausible words and measures attempts in a separate practice view.
- [Google Project Gameface](https://github.com/google/project-gameface) demonstrates using MediaPipe face landmarks for local head-controlled input. StillVoice uses head or hand movement with a return-to-center requirement and sensitivity settings.

StillVoice implements these interaction patterns with its own code. Typing targets and practice measurements stay inside the workspace. Webcam controls depend on the user having a comfortable and reliably detectable movement.

## Generated wallpapers

The built-in ImageGen tool produced the following widescreen wallpapers in `public/wallpapers`. Each used a 16:9 landscape photograph prompt with an uncluttered middle for desktop windows and excluded people, text, borders, and watermarks.

- **Monsoon Hills**, `monsoon-hills.png`. A rain-washed Eastern Ghats valley in Odisha just after a monsoon shower, layered eucalyptus green ridgelines, drifting pale mist, a quiet low horizon, diffuse light, and restrained contrast.
- **Chandipur Dawn**, `chandipur-dawn.png`. Chandipur on the Odisha coast at low tide, pale sand flats with wet sand texture, a narrow mirrored ribbon of water, a blue-gray horizon, muted apricot glow, and calm cyan tones.
- **Indigo Dunes**, `indigo-dunes.png`. A quiet desert at blue hour with overlapping dark mauve dunes, dusty indigo sky, a small crescent moon at upper right, and soft tonal transitions.
