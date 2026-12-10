# StillVoice Workspace

![StillVoice Workspace, founded by Hansraj Tiwari](docs/brand/readme-banner.jpg)

StillVoice Workspace is a quiet, accessible study desktop founded by **Hansraj Tiwari**. It gives students who find sustained typing or writing painful a choice of inputs. The main workflow is to start an assignment, write with the available input, take a quiet break, then return to the same draft and selection.

StillVoice’s own code is released under the MIT license, copyright Hansraj Tiwari. Third-party model licenses stay in their resource folders.

## Open the workspace

Run `StillVoice-Workspace-Setup.exe` on Windows x64. A three-second boot animation leads into the mood check-in. Use **Continue to check-in** to advance sooner. Reduced-motion startup uses a one-second still screen. The boot screen and Settings show the version. Use **Settings → Enter full screen** or F11 for the exhibition view. Escape returns to windowed mode.

- **Write** saves drafts on the device. Choose the grouped keyboard for dwell typing or use the dictation control for longer passages. The Windows build uses bundled English speech recognition.
- **Accessible typing** lives in **Write → Gesture keyboard**. **Large groups** gives head or hand dwell users larger targets. **Full keyboard** exposes letters in one step. **Switch scan** highlights a group and then a key. Use Space, Enter, or a switch mapped to either key. With Hand or Face motion input enabled in Camera, select **Use camera switch**, choose a direction you can comfortably repeat, and start from center. Pause scanning with its on-screen control or Escape.
- The keyboard supports English, Hindi, and Odia. Suggestions use starter phrases and words from recent local drafts. Choose a suggestion to complete the word at the caret, or use a quick phrase. **Typing Practice** measures grapheme-based speed, accuracy and on-screen selections separately from your drafts.
- **Camera** can select a built-in or USB camera. Choose **Hand** or **Face** to preview its local mesh. Recenter, then select **Enable motion input**. A short hand or head movement moves the pointer. Rest it over a supported control to select. Use the arrows in the window title bar to scroll. **Save snapshot** downloads the current frame as a PNG.
- **Connect** can open a local invitation for a phone or another PC on the same network. Select **Restart with LAN pairing**, then create and share an invitation. Approve the device on the PC. Revoke it from the same screen. Browser setup and network options are below.
- **Study Bridge** in Connect turns one request into a note, a linked assignment, and a Focus timer after review. Use it offline on the PC, or pair a phone for typed and spoken requests. See the [Study Bridge setup and exhibit guide](docs/study-bridge.md) for Telegram, USB tethering, and optional language help.
- **StillVoice** includes breathing, a short guided session, audio, an original poem and a lakeshore scene. **Resume workspace** restores the original draft when launched from Write.
- **Focus** includes a Pomodoro timer with configurable work and break lengths. **Quill** can open apps, suggest study steps or a flashcard, and read draft text using an available local voice. Draft or task changes from Quill require approval.
- **Start → School tools** contains Class Roster, Attendance, Assignments, Timetable, Gradebook, Noticeboard, and Resources. Use Class Roster first to populate attendance and grades. Teachers can create and review assignments, and students can attach a workspace draft. The school records and both assignment views are local to this workspace.
- **Clock** shows the local time and date and runs a stopwatch and alarms. Leave the workspace running for on-time alarms. The date and bell on the taskbar open the notification panel for alarms, due assignments, classes and announcements.
- **Quick settings** controls workspace brightness and volume and opens the Windows Wi-Fi, Bluetooth, and display settings. The brightness slider dims the workspace window. Change language, pin apps, or adjust taskbar alignment and motion in **Settings**. Hindi and Odia cover the boot flow, shell and new school tools.
- **Start → Power** offers Sleep, Restart and Shut down for the workspace. Restart plays the loading sequence in the same window. Press **Ctrl+.** with the workspace window focused to wake from the black shutdown screen. Sleep can also wake from its on-screen button.
- **Right-click the desktop** to Refresh, Personalize, or open display settings. Personalize includes nine built-in wallpapers, an image picker, wallpaper fit, and accent colors. **Right-click the taskbar** for alignment, animation, clock visibility and a shortcut to taskbar settings. Use **Shift+F10** when either area has keyboard focus. Personalize and taskbar settings are also available directly in Quick Settings.
- **Modes** changes the current session’s tool, palette and display settings. **Reset Room** offers five self-paced grounding prompts and saves a small next step locally. The design draws on the [WHO stress guide](https://www.who.int/publications/i/item/9789240003927) and the [NHS breathing guide](https://www.nhs.uk/mental-health/self-help/guides-tools-and-activities/breathing-exercises-for-stress/).
- **Focus Lock** uses full-screen kiosk display inside the Windows app. Use **Ctrl+\** to toggle it, or **Escape** or **Exit Focus Lock** to leave. **Ctrl+Shift+Space** reliably opens workspace Start. StillVoice responds to the Windows key only when Windows passes it to the app. [Windows Keyboard Filter requirements](https://learn.microsoft.com/en-us/windows/configuration/keyboard-filter/)
- **Guide** walks through Large groups, Full keyboard, and Switch scan, with shortcuts to Write and Typing Practice. It also explains Face steering, Gaze calibration, dwell, and blink confirmation. The Hand and Face directional practice displays the last detected direction. [W3C pointer gesture guidance](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures)
- **Browser** searches the web and opens public HTTPS pages inside the Windows app. It uses a separate in-memory browser session with site permissions, pop-ups and downloads disabled. **About PC** shows the workspace version, Windows build, architecture, processors and memory. [Electron remote content guidance](https://www.electronjs.org/docs/latest/tutorial/security/)

## Companion

StillVoice Companion is a study presence on this desktop. It can be a lakeshore creature or a younger self the student draws from choices. It is not therapy, not a crisis service, and it is not monitored. With the brain off, it uses short lines written by people. If the student adds their own provider key, replies are marked **AI reply** and questions from the bank are marked **Written by a person**. The model does not see drafts, journal, check-in words, attendance, or face data. A message that sounds like immediate danger is not sent to a model. The card points to a trusted adult, Tele-MANAS (14416 or 1-800 891 4416), and emergency 112.

The same companion can appear at `/phone/companion` after the usual phone pairing, and in an approved one-to-one Discord or Telegram chat (`pet`, `breathe`, `toomuch`, `quiet`, `stuck`). Those chats do not control Windows. A plain guide is in `docs/companion.md`.

## Private check-in

On the Windows x64 framed app, with LAN off and the showcase overlay not requested, Focus and Write include **Check in now**. This is a private self-report. It does not use the camera or microphone, does not infer a feeling, and is not saved. Skip it and nothing is recorded.

Open it with the mouse, keyboard, or an existing on-screen switch target. Tab to **Check in now** and press Enter or Space. Choose any pressure or mood words you want, then **Show my check-in**. **Skip**, **Close check-in**, or Escape leaves without a report. A second report in the same open card can say whether the pressure you reported is lower, the same, or higher than the previous one in that card. Closing the card clears it. The words are not written into drafts, Journal, backups, or the companion view.

In a running Pomodoro focus block with at least 11 minutes left, **Start reminders** asks for one quiet reminder. After 10 minutes the existing status line says **Check-in available**. It does not start a break, play a sound, or move the cursor. It disappears at 11 minutes, or sooner if you press **Stop reminders**, leave Focus, pause, look away, lock the screen, or turn on Quiet View or Do not disturb. Quiet View and Do not disturb stop reminders only. **Check in now** still works. Write has the manual check-in and no scheduled reminder.

In Focus, **Take a break** inside the card pauses the timer and opens StillVoice. **Resume workspace** returns to the paused timer. In Write, use the existing **Take a break** after you review any dictated text. The check-in does not edit the draft or its selection.

This is not a stress measurement, an emotion reading, or a medical check. A separate pulse study is not part of this app.

## Affect Check

**Start → All apps → Affect Check** is a separate, opt-in reflection. It does not replace Private check-in, and it does not run until a sensor is turned on. It is not a medical check and it does not decide how you feel.

- **Face and eyes** reuses the camera already used for gaze. It reads expression, blinks, and brow tension. Frames are not saved.
- **Contactless pulse** estimates a pulse from facial color change. Heart-rate variability is withheld until 30 seconds of a steady signal. If you move, it says the signal is not steady enough instead of guessing.
- **Voice tone** shows estimated pitch and how it moved during the phrase, separately from the local model’s tone cue. A pitch value doesn’t identify an emotion. Words are discarded.
- **Face and voice result** compares cues captured during the same phrase. Two matching voice cues can break a close facial-expression tie, but they don’t override a clear facial result. **Read result aloud** uses a local voice and pauses microphone capture during playback.
- **Typing rhythm** uses key timing and pointer movement only. Typed characters are never read or stored.
- **Your baseline** is a one-minute calm sample for the current time of day. Only running averages are kept on this device. **Reset baseline** clears them.
- **Show taskbar status** can show a short word such as Steady or Signal low. **Open StillVoice** and **Open Reset Room** are the same calm breaks as the rest of the workspace.

On a machine like a GTX 1650 with 16 GB of RAM, the checker stays on the CPU. Expression, pulse, and voice models load only while that sensor is on, and they unload when the window blurs, the screen locks, or the sensor is turned off. Run this once before using the desktop models:

```powershell
node scripts/Setup-AffectPacks.mjs
```

Face shape and typing rhythm still work if a model pack is missing. The packs are local files under `resources/affect` and are not committed to git.

## Develop and run

```powershell
npm ci
npm test
npm run build
npm run serve -- --host 127.0.0.1 --port 3000
```

For a desktop app window, run `npm start`. With the .NET 8 SDK installed on Windows x64, use `npm run make` to publish SysBridge and build the unpacked app and Squirrel installer under `out\v0.8.0`. The older showcase installer and recovery scripts in the next section still refer to the installed v0.7.0 showcase. Run the browser checks with `npm run test:e2e`, `node tests/tools.e2e.mjs`, `node tests/camera.e2e.mjs` and `node tests/pairing-ui.mjs` with Chrome installed.

### Native Linux and macOS builds

Build on the target OS and architecture. Run `npm ci` with Node 24 and the local C/C++ tools, Python, CMake, and `tar` available. The portable build compiles the pinned CPU Whisper executable and verifies the local speech models before packaging.

- **Linux x64.** Run `npm run make:portable`. Install the build host's `dpkg`, `fakeroot`, and `rpmbuild` tools for the DEB and RPM makers. To build just the DEB, use `npm run make:portable -- --targets=@electron-forge/maker-deb`. Builds go under `out/v0.8.0-linux-x64`. Use the oldest supported Linux distribution when building artifacts for wider distribution.
- **macOS Apple Silicon.** Run `npm run make:portable` on a Mac with Xcode command-line tools for an unsigned test DMG. For distribution, provide `STILLVOICE_MAC_SIGN_IDENTITY` with a Developer ID Application identity and `STILLVOICE_MAC_NOTARY_PROFILE` with a notarization profile from the local Keychain. A signed build uses a separate output directory.
- Use `npm run make:portable -- --package-only` for the unpacked app. The Windows showcase overlay remains available through the Windows build.

The Ubuntu 26.04 rehearsal DEB uses glibc 2.43 and AVX2. It was exercised through WSLg on the X11 path. An Ubuntu 24.04 release package requires its own build and validation.

For phone access from the browser build, close the loopback server and start `npm run serve -- --host 0.0.0.0 --port 3000` on a trusted local network. Open the workspace on the PC at `http://localhost:3000/`, then go to Connect and approve the device. The second device may need access through the existing Windows firewall. The server also accepts `--hostname NAME --tls-cert FILE --tls-key FILE` for a certificate the devices trust. The phone's default controller uses touch and typed text. Audio and camera permissions in a browser depend on its secure origin and browser settings. The Windows and browser versions use separate local storage.

## Local voice commands

In the desktop app, open **Quick settings → Voice command**. Say **Open Write**, **Open Lab Notebook**, **Start a 25-minute focus timer**, or **Pause timer**. StillVoice submits a short command when you finish speaking. You can also select **Send voice command**. The microphone closes at submission, at the end of the brief listening window, or on cancellation.

Say **Show numbers**. When StillVoice listens again, say **Choose number eight** or use the number displayed on your control. For another try, use **Speak selection**. Quick settings also has a **Show numbers** button. Numbers apply to the currently displayed controls and clear when you move to another view. Say **Scroll down**, **Scroll up**, **Next page** or **Previous page** in PDF Reader, or **Go back** to return to a previous view. You can type these navigation commands into Quill too. Say **Open Quill** during a voice command to open the companion.

**Calibrate vocal activation** first measures the room and then listens for two short hums with a pause between. **Turn on vocal activation** uses that pattern to start the next spoken command without another button press. Calibration stays in memory for the selected microphone. The armed window ends after the command, on leaving the workspace, or after 90 seconds. Check the live microphone indicator in the taskbar, and use **Cancel voice command** to disarm at any time.

Run **node scripts/Setup-WakePack.mjs** to try the optional local English wake pack from source. Select **Listen for Hey StillVoice**, say **Hey StillVoice**, and wait for the command prompt. The wake mode uses the same single-command window and release behavior as vocal activation.

Run **node scripts/Setup-VoicePack.mjs** once to provision the pinned English sherpa-onnx model for source launches. The downloaded files are verified against the checked-in SHA-256 manifest. On Windows, the existing English Whisper pack also provides a fallback if the command model is absent. Recognition is local after setup.

## Gaze and blink controls

Open **Camera**, turn the camera on, and choose **Gaze**. Select **Calibrate gaze**. If blink thresholds are not already saved, the first step asks you to look straight ahead with both eyes open. Then follow the dots. StillVoice validates the fit at separate points and saves the coefficients for that camera and display geometry. The open-eye thresholds stay in memory for this camera until blink calibration replaces them. Use **Check gaze alignment** after moving the camera or changing the window placement. If that center check fails, gaze selection stays off until you calibrate again. If a full recalibration does not pass its separate checks, the last passing alignment stays available. Select **Face** for head pointing, or use switch scanning, when gaze cannot see both eyes.

For blink confirmation, select **Calibrate blink** in **Face** or **Gaze**, blink normally during the first step, and follow the prompt for two comfortable held blinks. The thresholds come from those samples, so a higher resting eye score can still pass. Select **Blink** and enable motion input. Look at a target, close both eyes briefly, then reopen to select. An ordinary blink pauses gaze dwell instead of clicking or making you move again. **Dwell**, switch scanning, and the regular keyboard remain available in **Typing Practice**. Calibration stores coefficients and thresholds locally, not eye images.

If tracking falls behind, selection pauses and the camera says tracking is too slow. It does not report that as a missing face. Selection resumes when new frames arrive in time. Resize, mirror, display, or camera changes require gaze calibration again before motion can be turned back on.

In the gesture keyboard, use **Pause motion input** to rest. **Resume motion input** remains selectable with your camera. With gaze, **Check gaze alignment** samples the center without closing your draft or practice. After the check, resume when ready. If alignment fails, you can recalibrate or use **Switch scan**.

With Dwell selected, **Camera → Dwell timing** saves separate timings for workspace controls, typing, and editing. Typing follows the workspace timing by default. Set it independently for characters, spaces, suggestions, and quick phrases. Backspace and Undo have their own editing timing and start at one second.

In the gesture keyboard, open **Typing shortcuts** and save an abbreviation such as **rsv** for **review the science variables**. Type the abbreviation in Write or Typing Practice, then choose **Review shortcut**. Edit the proposed text if needed and select **Insert expansion**. Switch scan can choose both steps. **Undo** restores the original abbreviation.

## Terminal

Open **Terminal** from Start or say **Open Terminal**. Choose **Start shell** for your home folder or **Start in folder** for a folder selected in the native dialog. Use **F6** to reach the workspace controls and **Return to workspace** to go back to the previous tool.

**Dictate command** places reviewed speech in the editable command draft. **Run command** sends the draft to the current shell. Multiline paste goes into the draft for an additional review. The shell can maintain its own command history.

Closing the panel closes its local shell. Programs that deliberately detach can continue in the operating system. The embedded Windows PowerShell session uses basic console editing so multilingual input keeps its combining marks. **Open system terminal** opens a separate shell with its usual editing features.

## Subjects and Journal

Open **Start → Journal** and add a subject. Link a draft, imported reading, lab entry, or assignment that already exists. Search the Journal by title, subject, or text from linked drafts, labs, and assignments. Removing a link keeps the original work.

With a subject selected, use **Save position to Journal** in Write or **Save reading to Journal** in Reader. **Resume** opens the saved text selection or PDF page. If the draft text changed after you saved the position, Resume uses its current selection. You can also say **Open Journal** or **Resume Biology**, using the name of your subject. Completed Focus blocks and changes to linked assignments appear in the Journal locally.

In Reader, open the page text, select a passage, and choose **Save a passage**. Review the excerpt and save it as an editable note or a flashcard. **Open source** returns to the original PDF page or the current text of a draft. New notes and cards also appear in the active subject's Journal.

### Offline backup and recovery

Use **Export subject backup** in Journal for linked work and cited readings, or **Settings → Backup and recovery → Export workspace backup** for the whole workspace. Saved recordings are included in workspace backups when you select **Include saved recordings in backup**. Backups are local files up to 64 MB and can contain private schoolwork.

In **Backup and recovery**, choose the backup, review its contents, and select **Restore as a separate profile**. Open the verified profile from the list. StillVoice preserves the original workspace and offers **Open original workspace** from a recovery profile. Importing an identical backup again opens the existing recovery option and retains changes made there.

## Showcase & Recovery

Use the unpacked Windows x64 v0.7.0 showcase bundle and a separate standard local account. Close other StillVoice copies before first demo sign-in. The resident demo session keeps port `42913`.

1. Extract `StillVoice-Workspace-Showcase-v0.7.0.zip`. Open elevated 64-bit Windows PowerShell in the extracted directory and run the install command. Omit `-CreateAccount` to use an existing standard local demo account.

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Install-Showcase.ps1 -AccountName StillVoice -CreateAccount
   ```

2. Sign in manually as `StillVoice` once to create its profile. From elevated PowerShell in your original account, apply the demo-only lock policy. This uses the installed demo SID and supports both signed-in and signed-out demo profiles.

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:ProgramFiles\StillVoice Showcase\0.7.0\scripts\Install-Showcase.ps1" -ApplyPolicy
   ```

3. In ordinary PowerShell as `StillVoice`, set the wallpaper and icon preferences and create the **Rollback StillVoice Showcase** shortcut. Sign out and back in to start the overlay. The boot screen waits for **Continue to check-in**, then for a mood or **Skip check-in**. Nothing enters the workspace on its own.

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:ProgramFiles\StillVoice Showcase\0.7.0\scripts\Install-Showcase.ps1" -ConfigureProfile
   ```

4. Open PowerShell or Terminal from the StillVoice launcher and run the rehearsal helper. Use a second device or a recording to time each switch from the request to a usable Windows account picker. Track account selection and authentication separately. Keep notes through demo sign-outs and reopen the helper to record the results.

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

After manual rehearsal and rollback pass, reinstall the demo task, reapply the demo lock policy, prepare its profile again, and confirm a manual demo sign-in. Then run Microsoft's `Autologon64.exe` separately, enter the demo credentials in its dialog, and select **Enable**. Hold **Shift** before automatic sign-in to bypass it for that boot. To undo it, select **Disable** in Autologon before running showcase rollback. Windows stores the demo password as an LSA secret that a local administrator can retrieve. [Microsoft Sysinternals Autologon](https://learn.microsoft.com/en-us/sysinternals/downloads/autologon)

## Bundled assets

- Face and hand landmarks use Google's MediaPipe Tasks Vision models and WebAssembly runtime. The files are bundled for local inference.
- Desktop English dictation uses CPU whisper.cpp and the quantized `tiny.en` model. The Windows runtime license is in `resources/whisper`. Native Linux and macOS packages carry the license beside the executable and model.
- PDF rendering uses Mozilla PDF.js. The preview image and poem were created for this prototype.

Quill runs a limited local command set. Notes and lab trials are stored locally and can be exported. The prototype focuses on access and study support for people with symptoms that affect writing. Trials with students, physical cameras, switches and phones should record the specific device and input used.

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
