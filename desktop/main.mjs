import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from 'electron';
import { access } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arch, availableParallelism, release, totalmem } from 'node:os';
import { createStaticServer, listen } from '../server/index.mjs';
import { commandKey } from '../server/workspace-input.mjs';
import { createWebReader } from './web-reader.mjs';
import { desktopLanMode, lanRelaunchArgs } from './lan-mode.mjs';
import { allowAppPermission, sameAppOrigin } from './policy.mjs';
import { createSpeechService } from './speech.mjs';
import { completeSquirrelEvent, squirrelShortcutOption } from './windows-install.mjs';
import { demoAccountSid, launchMode } from './launch-mode.mjs';
import { createOverlay, showOverlaySplash } from './overlay-windows.mjs';
import { resolveSysBridge } from './sysbridge.mjs';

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
let waitingForSpeech = false;
let restarting = false;
let focusLocked = false;
let wasFullscreen = false;
let webReader;
let workspaceActive = false;

function trustedSender(event) {
  if (!appWindow || appWindow.isDestroyed() || event.sender !== appWindow.webContents) return false;
  const sender = event.senderFrame;
  const main = appWindow.webContents.mainFrame;
  return sender && sender.routingId === main.routingId && sender.processId === main.processId &&
    sameAppOrigin(sender.url, origin);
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
  if (enabled) wasFullscreen = appWindow.isFullScreen();
  focusLocked = enabled;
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
  view.on('did-start-navigation', () => webReader?.hide());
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
    throw new Error('The workspace build is missing. Build the app before opening the Windows client.');
  });
  const configuredPort = process.env.STILLVOICE_PORT ?? String(DEFAULT_PORT);
  const port = Number(configuredPort);
  if (!/^\d+$/.test(configuredPort) || port < 1024 || port > 65535) {
    throw new Error('Set STILLVOICE_PORT to a port between 1024 and 65535.');
  }
  server = createStaticServer({ dist, lan: useLan });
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
    if (trustedSender(event)) workspaceActive = awake === true;
  });
  ipcMain.handle('stillvoice:web', (event, kind, value) => trustedSender(event) && webReader ? webReader.command(kind, value) : false);
  ipcMain.handle('stillvoice:pc', (event) => trustedSender(event) ? {
    os: process.platform === 'win32' ? 'Windows' : process.platform, release: release(), architecture: arch(),
    memory: Math.round(totalmem() / (1024 ** 3)), cores: availableParallelism(),
    electron: process.versions.electron, version: app.getVersion(),
  } : null);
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
  const resourceDir = app.isPackaged
    ? join(process.resourcesPath, 'whisper')
    : join(app.getAppPath(), 'resources', 'whisper');
  speech = createSpeechService({ resourceDir });
  ipcMain.on('stillvoice:speech:available', (event) => {
    event.returnValue = Boolean(trustedSender(event) && speech.available());
  });
  ipcMain.handle('stillvoice:speech:transcribe', (event, wave) => {
    if (!trustedSender(event)) throw new Error('Open the workspace’s Windows window to use offline dictation.');
    return speech.transcribe(wave);
  });
  await openWorkspaceWindow();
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
    overlay?.close();
    server?.close();
    if (waitingForSpeech) return;
    const cleanup = speech?.cancel();
    if (!cleanup) return;
    waitingForSpeech = true;
    event.preventDefault();
    void cleanup.finally(() => app.quit());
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
