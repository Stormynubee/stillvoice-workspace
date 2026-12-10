import { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, safeStorage, session, shell } from 'electron';
import { existsSync } from 'node:fs';
import { access } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arch, availableParallelism, release, totalmem } from 'node:os';
import { createStaticServer, listen } from '../server/index.mjs';
import { createPairingMiddleware } from '../server/pairing.mjs';
import { commandKey } from '../server/workspace-input.mjs';
import { createWebReader } from './web-reader.mjs';
import { desktopLanMode, lanRelaunchArgs } from './lan-mode.mjs';
import { allowAppPermission, sameAppOrigin } from './policy.mjs';
import { createSpeechService, speechResources } from './speech.mjs';
import { createVoiceService } from './voice.mjs';
import { createAffectService } from './affect.mjs';
import { createWakeService } from './wake.mjs';
import { createTerminalBroker } from './terminal.mjs';
import { createTerminalPlatform } from './terminal-platform.mjs';
import { completeSquirrelEvent, squirrelShortcutOption } from './windows-install.mjs';
import { demoAccountSid, launchMode } from './launch-mode.mjs';
import { createOverlay, showOverlaySplash } from './overlay-windows.mjs';
import { resolveSysBridge } from './sysbridge.mjs';
import { confirmationFor, pcSenderAllowed, routeAction, validateAction } from '../src/core/pc-actions.mjs';
import { createStudyBridgeHost } from './study-bridge-host.mjs';
import { createAttendanceHost } from './attendance-host.mjs';
import { companionSenderAllowed, createCompanionStore } from './companion-store.mjs';
import { createCompanionBrain } from './companion-brain.mjs';
import { createCompanionVoice } from './companion-voice.mjs';
import { createAttendanceRuntime } from './attendance-runtime.mjs';
import { createStudyUsb } from './study-usb.mjs';

const DEFAULT_PORT = 42913;
const policy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data: https:",
  "media-src 'self' blob: data: https:",
  "font-src 'self' data:",
  "connect-src 'self' https:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const externalOrigins = new Set(['https://stillvoice.life']);
const systemSettings = new Map([
  ['wifi', 'ms-settings:network-wifi'],
  ['bluetooth', 'ms-settings:bluetooth'],
  ['display', 'ms-settings:display'],
  ['sound', 'ms-settings:sound'],
  ['accessibility', 'ms-settings:easeofaccess'],
  ['mouse', 'ms-settings:mousetouchpad'],
  ['keyboard', 'ms-settings:keyboard'],
  ['notifications', 'ms-settings:notifications'],
  ['night-light', 'ms-settings:nightlight'],
  ['battery', 'ms-settings:batterysaver'],
]);
const useLan = desktopLanMode(process.argv.slice(1), process.env.STILLVOICE_LAN);
const startFullscreen = process.argv.includes('--fullscreen');
const overlayRequested = process.platform === 'win32' && process.arch === 'x64' &&
  launchMode(process.argv.slice(1)) === 'overlay';
let overlay;
let closeSplash;
const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url));
let appWindow;
let server;
let origin;
let speech;
let voice;
let affect;
let wake;
let terminal;
let waitingForCleanup = false;
let restarting = false;
let focusLocked = false;
let wasFullscreen = false;
let webReader;
let workspaceActive = false;
let study;
let attendance;
let attendanceRuntime;
let kioskWindow;
let studyUsb;
let pairingMiddleware;
let windowsLocked = false;
let suspended = false;
let lastStudyAvailability = false;

function studyAvailable() {
  return Boolean(appWindow && !appWindow.isDestroyed() && workspaceActive && !focusLocked && !windowsLocked && !suspended);
}

function sendStudy(channel, value) {
  if (!appWindow || appWindow.isDestroyed() || appWindow.webContents.isDestroyed()) return false;
  appWindow.webContents.send(channel, value);
  return true;
}

function refreshStudyAvailability() {
  const enabled = studyAvailable();
  pairingMiddleware?.setStudyEnabled(enabled);
  if (enabled !== lastStudyAvailability) {
    lastStudyAvailability = enabled;
    if (enabled) study?.resume();
    else study?.invalidate();
  }
  sendStudy('stillvoice:study:availability', enabled);
}

function trustedSender(event) {
  if (!appWindow || appWindow.isDestroyed() || event.sender !== appWindow.webContents) return false;
  const sender = event.senderFrame;
  const main = appWindow.webContents.mainFrame;
  return sender && sender.routingId === main.routingId && sender.processId === main.processId &&
    sameAppOrigin(sender.url, origin);
}

function kioskSender(event) {
  if (!kioskWindow || kioskWindow.isDestroyed() || event.sender !== kioskWindow.webContents) return false;
  const sender = event.senderFrame;
  const main = kioskWindow.webContents.mainFrame;
  return sender && sender.routingId === main.routingId && sender.processId === main.processId &&
    sameAppOrigin(sender.url, origin);
}

function closeAttendanceKiosk() {
  if (kioskWindow && !kioskWindow.isDestroyed()) kioskWindow.close();
}

function openAttendanceKiosk() {
  if (!origin) return;
  if (kioskWindow && !kioskWindow.isDestroyed()) { kioskWindow.focus(); return; }
  const kioskSession = session.fromPartition('stillvoice-attendance');
  kioskWindow = new BrowserWindow({
    title: 'StillVoice check-in', width: 980, height: 760, backgroundColor: '#f7f1e6', autoHideMenuBar: true,
    webPreferences: {
      session: kioskSession, preload: fileURLToPath(new URL('./attendance-preload.cjs', import.meta.url)),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
    },
  });
  kioskSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const videoOnly = permission === 'media' && (!Array.isArray(details?.mediaTypes) || details.mediaTypes.every(type => type === 'video'));
    callback(Boolean(videoOnly && contents === kioskWindow?.webContents));
  });
  kioskWindow.on('closed', () => { kioskWindow = null; void attendance?.handle('kioskStop', null, 'staff'); });
  void kioskWindow.loadURL(`${origin}/attendance-kiosk.html`);
}

function requireActiveVoiceWindow(event) {
  if (!trustedSender(event) || !workspaceActive || !appWindow.isFocused()) {
    throw new Error('Open the active StillVoice workspace to use voice commands.');
  }
}

function terminalOwner(event, focused = false) {
  if (!trustedSender(event) || (focused && (!workspaceActive || focusLocked || !appWindow.isFocused()))) {
    throw new Error('Use the active local workspace to start or type in Terminal.');
  }
  return event.sender;
}

function suspendVoice() {
  voice?.cancel();
  wake?.stop();
  affect?.close();
  if (appWindow && !appWindow.isDestroyed()) appWindow.webContents.send('stillvoice:voice:suspended');
}

function showExistingWindow() {
  if (!appWindow || appWindow.isDestroyed()) return;
  if (appWindow.isMinimized()) appWindow.restore();
  appWindow.show();
  appWindow.focus();
}

function toggleFullscreen() {
  if (!focusLocked && appWindow && !appWindow.isDestroyed()) appWindow.setFullScreen(!appWindow.isFullScreen());
}

function setFocusLock(enabled) {
  if (!appWindow || appWindow.isDestroyed() || typeof enabled !== 'boolean') return false;
  if (enabled === focusLocked) return focusLocked;
  if (enabled) {
    wasFullscreen = appWindow.isFullScreen();
    void terminal?.closeOwner(appWindow.webContents);
    closeAttendanceKiosk();
  }
  focusLocked = enabled;
  refreshStudyAvailability();
  appWindow.setKiosk(enabled);
  if (!enabled) appWindow.setFullScreen(wasFullscreen);
  appWindow.webContents.send('stillvoice:focus-changed', focusLocked);
  return focusLocked;
}

function handleWorkspaceKey(event, input) {
  if (!appWindow || appWindow.isDestroyed() || input.type !== 'keyDown') return;
  if (!workspaceActive && !(focusLocked && input.key === 'Escape')) return;
  const action = commandKey(input);
  if (action === 'lock' || (focusLocked && input.key === 'Escape')) {
    event.preventDefault();
    setFocusLock(!focusLocked);
  } else if (action === 'start' || action === 'meta') {
    event.preventDefault();
    if (overlay?.active) {
      if (action === 'start') void overlay.openPanel('start', true);
      return;
    }
    if (action === 'meta' && focusLocked) return;
    appWindow.webContents.focus();
    appWindow.webContents.send('stillvoice:start-shortcut');
  } else if (input.key === 'Escape' && appWindow.isFullScreen()) {
    event.preventDefault();
    appWindow.setFullScreen(false);
  }
}

function openExternalIfAllowed(value) {
  if (focusLocked) return;
  try {
    const url = new URL(value);
    if (externalOrigins.has(url.origin) && !url.username && !url.password) {
      void shell.openExternal(url.href).catch(() => {});
    }
  } catch {
    // Invalid URLs remain blocked.
  }
}

function applySessionPolicy(workspaceSession) {
  workspaceSession.setPermissionCheckHandler((contents, permission, requestingOrigin, details) =>
    contents === appWindow?.webContents && allowAppPermission(permission, requestingOrigin, details, origin)
  );
  workspaceSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(contents === appWindow?.webContents &&
      allowAppPermission(permission, details.requestingUrl ?? contents.getURL(), details, origin));
  });
  workspaceSession.webRequest.onHeadersReceived({ urls: [origin + '/*'] }, (details, callback) => {
    if (details.resourceType !== 'mainFrame') {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [policy],
      },
    });
  });
}

async function openWorkspaceWindow() {
  const workspaceSession = session.fromPartition('persist:stillvoice-workspace');
  applySessionPolicy(workspaceSession);
  appWindow = new BrowserWindow({
    title: 'StillVoice Workspace',
    width: 1360,
    height: 900,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: '#152a24',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      session: workspaceSession,
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  const view = appWindow.webContents;
  webReader = createWebReader(appWindow, status => {
    if (!view.isDestroyed()) view.send('stillvoice:web-status', status);
  }, handleWorkspaceKey);
  view.setWindowOpenHandler(({ url }) => {
    openExternalIfAllowed(url);
    return { action: 'deny' };
  });
  view.on('will-navigate', (event, destination) => {
    const url = event.url ?? destination;
    if (!sameAppOrigin(url, origin)) {
      event.preventDefault();
      openExternalIfAllowed(url);
    }
  });
  view.on('will-attach-webview', (event) => event.preventDefault());
  view.on('before-input-event', handleWorkspaceKey);
  view.on('did-start-navigation', (event, _url, inPlace, mainFrame) => {
    webReader?.hide();
    if ((event.isMainFrame ?? mainFrame) !== false && !(event.isSameDocument ?? inPlace)) {
      workspaceActive = false;
      refreshStudyAvailability();
      void terminal?.closeOwner(view);
    }
  });
  view.on('render-process-gone', () => {
    workspaceActive = false;
    refreshStudyAvailability();
    void terminal?.closeOwner(view);
  });
  view.on('destroyed', () => { void terminal?.closeOwner(view); });
  appWindow.once('ready-to-show', () => {
    if (overlayRequested) return;
    if (startFullscreen) appWindow.setFullScreen(true);
    appWindow.show();
  });
  appWindow.on('closed', () => {
    overlay?.close();
    webReader?.close();
    appWindow = undefined;
  });
  if (overlayRequested) {
    const executable = resolveSysBridge({
      packaged: app.isPackaged, resourcesPath: process.resourcesPath,
      appPath: app.getAppPath(), devOverride: process.env.STILLVOICE_SYSBRIDGE,
    });
    overlay = createOverlay({
      workspace: appWindow, origin, preload, executable, sid: demoAccountSid(process.argv.slice(1)),
      onFallback: () => {
        if (appWindow && !appWindow.isDestroyed()) {
          setFocusLock(false);
          if (appWindow.isFullScreen()) appWindow.setFullScreen(false);
        }
        showExistingWindow();
      },
      onWorkspaceFocus: showExistingWindow,
    });
    appWindow.on('unresponsive', () => overlay?.fallback(new Error('The workspace stopped responding.')));
    view.on('render-process-gone', () => overlay?.fallback(new Error('The workspace renderer exited.')));
  }
  await appWindow.loadURL(origin);
  if (overlayRequested && appWindow) {
    await overlay.start();
    showExistingWindow();
    closeSplash?.();
  }
}

async function prepare() {
  const dist = join(app.getAppPath(), 'dist');
  await access(join(dist, 'index.html')).catch(() => {
    throw new Error('The workspace build is missing. Build the app before opening the desktop client.');
  });
  const configuredPort = process.env.STILLVOICE_PORT ?? String(DEFAULT_PORT);
  const port = Number(configuredPort);
  if (!/^\d+$/.test(configuredPort) || port < 1024 || port > 65535) {
    throw new Error('Set STILLVOICE_PORT to a port between 1024 and 65535.');
  }
  pairingMiddleware = createPairingMiddleware({
    lan: useLan, extraCompanionBases: () => studyUsb?.base() ? [studyUsb.base()] : [],
  });
  pairingMiddleware.setStudyEnabled(false);
  studyUsb = createStudyUsb({ dist, pairingMiddleware });
  server = createStaticServer({ dist, pairingMiddleware });
  try {
    await listen(server, { host: useLan ? '0.0.0.0' : '127.0.0.1', port });
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      throw new Error('The workspace port ' + port + ' is already in use. Close the other workspace instance and reopen.');
    }
    throw error;
  }
  origin = 'http://127.0.0.1:' + port;

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'View', submenu: [{ label: 'Toggle full screen', accelerator: 'F11', click: toggleFullscreen }] },
    { label: 'Workspace', submenu: [{ role: 'close' }] },
  ]));
  ipcMain.handle('stillvoice:overlay:active', (event) => Boolean(trustedSender(event) && overlay?.active));
  ipcMain.handle('stillvoice:overlay:model', (event) => overlay?.isSurface(event) ? overlay.model : null);
  ipcMain.on('stillvoice:overlay:publish', (event, model) => {
    if (trustedSender(event) && model && typeof model === 'object') overlay?.publish(model);
  });
  ipcMain.handle('stillvoice:overlay:action', (event, action, value) => {
    if (overlay?.isSurface(event)) return overlay.request(action, value);
    if (!trustedSender(event) || !overlay?.active) return false;
    if (action === 'disconnect') return overlay.nativeCommand('disconnect');
    if (action === 'panel' && (value === 'start' || value === 'quick')) return overlay.openPanel(value, true);
    return false;
  });
  ipcMain.handle('stillvoice:fullscreen:get', (event) =>
    trustedSender(event) ? appWindow.isFullScreen() : false
  );
  ipcMain.handle('stillvoice:check-in:available', event => Boolean(
    trustedSender(event) && process.platform === 'win32' && process.arch === 'x64' && !overlayRequested && !useLan,
  ));
  ipcMain.handle('stillvoice:system-settings', async (event, kind) => {
    if ((!trustedSender(event) && !overlay?.isSurface(event)) || focusLocked ||
        process.platform !== 'win32' || !systemSettings.has(kind)) return false;
    try {
      await shell.openExternal(systemSettings.get(kind));
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.handle('stillvoice:fullscreen:set', (event, enabled) => {
    if (!trustedSender(event) || focusLocked || typeof enabled !== 'boolean') return false;
    appWindow.setFullScreen(enabled);
    return enabled;
  });
  ipcMain.handle('stillvoice:focus', (event, enabled) =>
    trustedSender(event) ? (typeof enabled === 'boolean' ? setFocusLock(enabled) : focusLocked) : false);
  ipcMain.on('stillvoice:shortcut-state', (event, awake) => {
    if (trustedSender(event)) {
      workspaceActive = awake === true;
      refreshStudyAvailability();
      if (!workspaceActive) void terminal?.closeOwner(event.sender);
    }
  });
  ipcMain.handle('stillvoice:web', (event, kind, value) => trustedSender(event) && webReader ? webReader.command(kind, value) : false);
  ipcMain.handle('stillvoice:pc', (event) => trustedSender(event) ? {
    os: process.platform === 'win32' ? 'Windows' : process.platform, release: release(), architecture: arch(),
    memory: Math.round(totalmem() / (1024 ** 3)), cores: availableParallelism(),
    electron: process.versions.electron, version: app.getVersion(),
  } : null);
  let pcHandsOff = false;
  ipcMain.handle('stillvoice:pc-action', async (event, input) => {
    if (!pcSenderAllowed({ trusted: trustedSender(event), kiosk: kioskSender(event) })) return null;
    if (input?.handsOff === true) { pcHandsOff = true; return { ok: false, message: 'Hands off.' }; }
    if (input?.handsOff === false) { pcHandsOff = false; return { ok: true, message: 'PC actions are on again.' }; }
    if (pcHandsOff) return { ok: false, message: 'Hands off.' };
    const checked = validateAction(input?.id, input?.params || {});
    const gate = confirmationFor(checked, { instant: false, source: input?.source || 'button' });
    if (!checked) return { ok: false, message: 'That action is not available.' };
    if (!gate.run && input?.confirmed !== true) return { ok: false, confirm: true, message: checked.preview };
    const route = routeAction(checked, { bridge: false });
    if (route.via === 'electron' && checked.id === 'open-settings') {
      const opened = systemSettings.has(checked.params.name);
      if (opened) { try { await shell.openExternal(systemSettings.get(checked.params.name)); } catch { return { ok: false, message: 'That settings page did not open.' }; } }
      return { ok: opened, message: checked.preview };
    }
    if (route.via === 'missing') return { ok: false, message: route.error };
    return { ok: true, message: checked.preview };
  });
  ipcMain.on('stillvoice:lan:get', (event) => {
    event.returnValue = Boolean(trustedSender(event) && useLan);
  });
  ipcMain.handle('stillvoice:lan:restart', (event, enabled) => {
    if (!trustedSender(event) || focusLocked || typeof enabled !== 'boolean' || useLan === enabled || restarting) return false;
    appWindow.webContents.session.flushStorageData();
    app.relaunch({ args: lanRelaunchArgs(process.argv, enabled) });
    restarting = true;
    setImmediate(() => app.quit());
    return true;
  });
  const resourceDir = speechResources({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() });
  speech = createSpeechService({ resourceDir });
  study = await createStudyBridgeHost({
    directory: app.getPath('userData'), safeStorage, speech, available: studyAvailable, send: sendStudy,
    async selectDecoder() {
      const { canceled, filePaths } = await dialog.showOpenDialog(appWindow, {
        title: 'Select the installed FFmpeg executable', properties: ['openFile'],
        ...(process.platform === 'win32' ? { filters: [{ name: 'FFmpeg executable', extensions: ['exe'] }] } : {}),
      });
      return canceled ? null : filePaths[0];
    },
  });
  const attendanceDir = app.isPackaged ? join(process.resourcesPath, 'attendance') : join(app.getAppPath(), 'resources', 'attendance');
  const attendanceReady = ['face_detection_yunet_2023mar.onnx', 'face_recognition_sface_2021dec.onnx']
    .every(name => existsSync(join(attendanceDir, name)));
  attendanceRuntime = attendanceReady ? createAttendanceRuntime(attendanceDir) : null;
  attendance = await createAttendanceHost({
    directory: app.getPath('userData'), safeStorage,
    recognize: attendanceRuntime ? (rgba, width, height) => attendanceRuntime.inspect(rgba, width, height) : null,
  });
  ipcMain.handle('stillvoice:attendance', async (event, kind, value) => {
    if (!trustedSender(event) || !attendance || focusLocked) return null;
    const result = await attendance.handle(kind, value, 'staff');
    if (kind === 'kioskStart' && result?.kiosk) openAttendanceKiosk();
    if (kind === 'kioskStop' || kind === 'lock') closeAttendanceKiosk();
    return result;
  });
  ipcMain.handle('stillvoice:attendance:kiosk', (event, kind, value) =>
    kioskSender(event) && attendance ? attendance.handle(kind, value, 'kiosk') : null);
  const companion = await createCompanionStore({ directory: app.getPath('userData'), safeStorage });
  const companionVoice = await createCompanionVoice({ directory: app.getPath('userData'), safeStorage });
  const companionBrain = await createCompanionBrain({
    directory: app.getPath('userData'), safeStorage,
    getCommandCode: () => study.commandCode(),
    getProfile: () => companion.handle('status', null, 'staff'),
    getMemories: async () => (await companion.handle('status', null, 'staff'))?.memories || [],
  });
  study.setCompanionAsk(async payload => {
    const result = await companionBrain.askMessaging(payload);
    return result?.code === 'safety' ? '' : (typeof result?.text === 'string' ? result.text : '');
  });
  ipcMain.handle('stillvoice:companion', (event, kind, value) => {
    if (!companionSenderAllowed({ trusted: trustedSender(event), kiosk: kioskSender(event) })) return null;
    if (typeof kind === 'string' && kind.startsWith('brain')) {
      return companionBrain.handle(kind, value, 'staff');
    }
    if (typeof kind === 'string' && (kind.startsWith('voice') || kind.startsWith('grownup'))) {
      return companionVoice.handle(kind, value);
    }
    return companion.handle(kind, value, 'staff');
  });
  ipcMain.handle('stillvoice:companion:nudge', (event, input) =>
    trustedSender(event) && studyAvailable() ? study.nudge(input) : false);
  ipcMain.handle('stillvoice:study:config', (event, kind, value) =>
    trustedSender(event) && (kind === 'status' || studyAvailable()) ? study.configure(kind, value) : null);
  ipcMain.handle('stillvoice:study:availability', event => Boolean(trustedSender(event) && studyAvailable()));
  ipcMain.handle('stillvoice:study:interpret', (event, text) =>
    trustedSender(event) ? study.interpret(text) : null);
  ipcMain.handle('stillvoice:study:respond', (event, ticket, result) =>
    trustedSender(event) && study.respond(ticket, result));
  ipcMain.handle('stillvoice:study:publish', (event, source, id, result) =>
    trustedSender(event) && studyAvailable() ? study.publish(source, id, result) : false);
  ipcMain.handle('stillvoice:study:usb', (event, action, address) => {
    if (!trustedSender(event) || !studyAvailable()) return null;
    if (action === 'status') return studyUsb.status();
    if (action === 'change' && (address === null || typeof address === 'string' && address.length <= 15)) {
      if (address && useLan) return { ok: false, message: 'Restart with this PC only before opening a cable-only link.' };
      return studyUsb.change(address);
    }
    return null;
  });
  const voiceRoot = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources');
  voice = createVoiceService({
    resourceDir: join(voiceRoot, 'voice'),
    addonRoot: app.isPackaged ? join(voiceRoot, 'voice') : undefined,
    fallback: speech,
  });
  wake = createWakeService({
    resourceDir: join(voiceRoot, 'voice'),
    addonRoot: app.isPackaged ? join(voiceRoot, 'voice') : undefined,
  });
  const affectRoot = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources');
  affect = createAffectService({
    resourceDir: join(affectRoot, 'affect'),
    ortRoot: app.isPackaged ? join(affectRoot, 'affect-runtime') : '',
    voiceRoot: app.isPackaged ? join(affectRoot, 'voice') : '',
  });
  const affectModality = value => value === 'rppg' || value === 'fer' || value === 'voice' || value === 'vad';
  ipcMain.handle('stillvoice:affect:status', event => trustedSender(event) ? affect.status() : null);
  ipcMain.handle('stillvoice:affect:prepare', (event, modality) => {
    if (!trustedSender(event) || !affectModality(modality)) return { unavailable: true };
    return affect.prepare(modality);
  });
  ipcMain.handle('stillvoice:affect:rppg', (event, buffer, dt) => {
    if (!trustedSender(event)) throw new Error('Open the StillVoice desktop workspace.');
    return affect.stepRppg(buffer, dt);
  });
  ipcMain.handle('stillvoice:affect:face', (event, buffer) => {
    if (!trustedSender(event)) throw new Error('Open the StillVoice desktop workspace.');
    return affect.inferFace(buffer);
  });
  ipcMain.handle('stillvoice:affect:voice', (event, buffer) => {
    if (!trustedSender(event)) throw new Error('Open the StillVoice desktop workspace.');
    return affect.inferVoice(buffer);
  });
  ipcMain.handle('stillvoice:affect:reset', (event, modality) => {
    if (!trustedSender(event)) return false;
    return affect.reset(modality === 'rppg' || modality === 'voice' ? modality : 'all');
  });
  ipcMain.handle('stillvoice:affect:stop', event => {
    if (trustedSender(event)) affect.close();
  });
  const shellPlatform = createTerminalPlatform({
    addonRoot: app.isPackaged ? join(process.resourcesPath, 'terminal') : undefined,
    chooseFolder: async () => {
      const result = await dialog.showOpenDialog(appWindow, {
        title: 'Choose the terminal folder', properties: ['openDirectory'],
      });
      return result.canceled ? null : result.filePaths[0];
    },
  });
  terminal = createTerminalBroker({
    getLaunch: shellPlatform.getLaunch,
    spawnWorker: shellPlatform.spawnWorker,
    deliver: (owner, event) => { if (!owner.isDestroyed()) owner.send('stillvoice:terminal:event', event); },
  });
  ipcMain.handle('stillvoice:terminal:available', event => Boolean(trustedSender(event) && shellPlatform.available()));
  ipcMain.handle('stillvoice:terminal:open', (event, settings) => terminal.open(terminalOwner(event, true), settings));
  ipcMain.handle('stillvoice:terminal:attach', (event, id) => terminal.ready(terminalOwner(event), id));
  ipcMain.handle('stillvoice:terminal:write', (event, id, data) => terminal.write(terminalOwner(event, true), id, data));
  ipcMain.handle('stillvoice:terminal:resize', (event, id, cols, rows) => terminal.resize(terminalOwner(event), id, cols, rows));
  ipcMain.handle('stillvoice:terminal:ack', (event, id, sequence) => terminal.ack(terminalOwner(event), id, sequence));
  ipcMain.handle('stillvoice:terminal:close', (event, id) => terminal.close(terminalOwner(event), id));
  ipcMain.handle('stillvoice:terminal:system', event => {
    terminalOwner(event, true);
    return shellPlatform.openSystem();
  });
  ipcMain.handle('stillvoice:voice:available', event => Boolean(trustedSender(event) && voice.available()));
  ipcMain.handle('stillvoice:voice:prepare', event => {
    requireActiveVoiceWindow(event);
    return voice.prepare();
  });
  ipcMain.handle('stillvoice:voice:recognize', (event, audio) => {
    requireActiveVoiceWindow(event);
    return voice.recognize(audio);
  });
  ipcMain.handle('stillvoice:voice:cancel', event => {
    if (trustedSender(event)) voice.cancel();
  });
  ipcMain.handle('stillvoice:wake:available', event => Boolean(trustedSender(event) && wake.available()));
  ipcMain.handle('stillvoice:wake:start', event => {
    requireActiveVoiceWindow(event);
    return wake.start();
  });
  ipcMain.handle('stillvoice:wake:feed', (event, id, audio) => {
    requireActiveVoiceWindow(event);
    return wake.feed(id, audio);
  });
  ipcMain.handle('stillvoice:wake:stop', (event, id) => {
    if (trustedSender(event) && Number.isSafeInteger(id)) wake.stop(id);
  });
  powerMonitor.on('suspend', suspendVoice);
  powerMonitor.on('lock-screen', suspendVoice);
  powerMonitor.on('suspend', () => { suspended = true; refreshStudyAvailability(); });
  powerMonitor.on('resume', () => { suspended = false; refreshStudyAvailability(); });
  powerMonitor.on('lock-screen', () => {
    windowsLocked = true;
    refreshStudyAvailability();
    if (appWindow && !appWindow.isDestroyed()) appWindow.webContents.send('stillvoice:screen-lock');
  });
  powerMonitor.on('unlock-screen', () => { windowsLocked = false; refreshStudyAvailability(); });
  powerMonitor.on('suspend', () => { void terminal.closeOwner(); });
  powerMonitor.on('lock-screen', () => { void terminal.closeOwner(); });
  ipcMain.on('stillvoice:speech:available', (event) => {
    event.returnValue = Boolean(trustedSender(event) && speech.available());
  });
  ipcMain.handle('stillvoice:speech:transcribe', (event, wave) => {
    if (!trustedSender(event)) throw new Error('Open the StillVoice desktop workspace to use offline dictation.');
    return speech.transcribe(wave);
  });
  await openWorkspaceWindow();
  appWindow.on('blur', suspendVoice);
}

const packagedWindows = app.isPackaged && process.platform === 'win32';
const installOption = packagedWindows ? squirrelShortcutOption(process.argv) : null;
if (packagedWindows) {
  const name = basename(process.execPath, extname(process.execPath));
  app.setAppUserModelId('com.squirrel.StillVoiceWorkspace.' + name);
}

if (installOption !== null) {
  void completeSquirrelEvent(process.execPath, installOption).catch(() => {}).finally(() => app.quit());
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.enableSandbox();
  app.on('second-instance', showExistingWindow);
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    closeAttendanceKiosk();
    attendance?.close();
    attendanceRuntime?.close();
    overlay?.close();
    server?.close();
    studyUsb?.close();
    voice?.close();
    affect?.close();
    wake?.stop();
    if (waitingForCleanup) return;
    const cleanup = [speech?.cancel(), terminal?.closeOwner(), study?.close()].filter(Boolean);
    if (!cleanup.length) return;
    waitingForCleanup = true;
    event.preventDefault();
    void Promise.allSettled(cleanup).finally(() => app.quit());
  });
  app.whenReady().then(() => {
    if (overlayRequested) closeSplash = showOverlaySplash();
    return prepare();
  }).catch((error) => {
    closeSplash?.();
    overlay?.close();
    dialog.showErrorBox('StillVoice Workspace could not start', error.message);
    app.exit(1);
  });
}
