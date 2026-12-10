import { BrowserWindow, screen } from 'electron';
import { apps } from '../src/core/workspace.mjs';
import { superviseSysBridge } from './sysbridge.mjs';

const builtIn = new Set(apps.map(app => app.id));
const panels = new Set(['start', 'switcher', 'lock', 'quick', 'notices']);
const settingIds = new Set(['brightness', 'volume', 'language', 'quiet', 'dnd']);
const actions = new Set(['focus', 'open-app', 'open-draft', 'power', 'setting', 'camera', 'stop-mic',
  'stop-sound', 'settings-page', 'cirrus', 'dismiss-notice', 'focus-lock']);

function live(win) { return win && !win.isDestroyed(); }

export function showOverlaySplash() {
  const win = new BrowserWindow({
    ...screen.getPrimaryDisplay().bounds, frame: false, focusable: false, skipTaskbar: true,
    movable: false, resizable: false, alwaysOnTop: true, backgroundColor: '#000000',
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  const markup = '<title>StillVoice is starting</title><meta charset="utf-8"><body style="background:#000;color:#fff;display:grid;place-items:center;height:100vh;margin:0;font:24px Georgia">StillVoice Workspace</body>';
  void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(markup)).catch(() => {});
  return () => { if (live(win)) win.destroy(); };
}

export function createOverlay({ workspace, origin, preload, executable, sid, onFallback, onWorkspaceFocus }) {
  const display = screen.getPrimaryDisplay();
  // BrowserWindow bounds are DIPs. SysBridge reads the HWND and sets its exact edges in physical pixels.
  const area = display.bounds;
  const height = 60;
  const dockBounds = { x: area.x, y: area.y + area.height - height, width: area.width, height };
  const panelAreaHeight = dockBounds.y - area.y;
  const normalBounds = workspace.getBounds();
  const model = { panel: null, apps: [], windows: [], workspace: null, error: '', active: false };

  const make = options => new BrowserWindow({
    frame: false, show: false, alwaysOnTop: true, skipTaskbar: true, roundedCorners: false,
    movable: false, resizable: false, fullscreenable: false, backgroundColor: '#152a24',
    webPreferences: { session: workspace.webContents.session, preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
    ...options,
  });
  const dock = make({ ...dockBounds, focusable: false, thickFrame: false, hasShadow: false,
    backgroundColor: '#f7f4ef', title: 'StillVoice dock' });
  const panel = make({ title: 'StillVoice controls' });
  let disposed = false;
  let bridge;
  let panelVersion = 0;
  const send = (win, channel, value) => {
    if (live(win) && !win.webContents.isDestroyed()) win.webContents.send(channel, value);
  };
  const broadcast = () => {
    send(dock, 'stillvoice:overlay:model', model);
    send(panel, 'stillvoice:overlay:model', model);
  };

  function isSurface(event) {
    return [panel, dock].some(win => {
      if (!live(win) || event.sender !== win.webContents || !event.senderFrame) return false;
      const main = win.webContents.mainFrame;
      return event.senderFrame.routingId === main.routingId && event.senderFrame.processId === main.processId &&
        event.senderFrame.url === origin + '/overlay.html#' + (win === dock ? 'dock' : 'panel');
    });
  }

  function close() {
    if (disposed) return;
    disposed = true;
    model.active = false;
    screen.off('display-removed', onDisplayRemoved);
    screen.off('display-metrics-changed', onDisplayChanged);
    bridge?.close();
    if (live(panel)) panel.destroy();
    if (live(dock)) dock.destroy();
  }

  function fallback(error) {
    if (disposed) return;
    console.error('StillVoice overlay:', error.message);
    close();
    if (live(workspace)) {
      workspace.setBounds(normalBounds);
      onFallback();
      send(workspace, 'stillvoice:overlay:active', false);
    }
  }

  function onDisplayRemoved(_event, changed) {
    if (changed.id === display.id) fallback(new Error('The overlay display was removed.'));
  }

  function onDisplayChanged(_event, changed, metrics) {
    if (changed.id === display.id && metrics.some(metric => ['bounds', 'scaleFactor', 'rotation'].includes(metric)))
      fallback(new Error('The overlay display changed.'));
  }

  function hidePanel(force = false) {
    if (model.panel === 'lock' && !force) return;
    panelVersion++;
    model.panel = null;
    model.error = '';
    if (live(panel)) panel.hide();
    broadcast();
  }

  function panelBounds(kind) {
    if (kind === 'lock') return area;
    const width = Math.min(kind === 'start' ? 600 : 460, area.width - 16);
    const height = Math.min(kind === 'switcher' ? 370 : 580, panelAreaHeight - 16);
    const x = kind === 'start' ? area.x + 8 : kind === 'switcher'
      ? area.x + Math.round((area.width - width) / 2) : area.x + area.width - width - 8;
    return { x, y: kind === 'switcher' ? area.y + Math.round((panelAreaHeight - height) / 2)
      : dockBounds.y - height - 8, width, height };
  }

  async function openPanel(kind, toggle = false) {
    if (!model.active || !panels.has(kind) || (model.panel === 'lock' && kind !== 'lock')) return;
    if (toggle && model.panel === kind) { hidePanel(); return; }
    const revision = ++panelVersion;
    model.panel = kind;
    model.error = '';
    panel.setBounds(panelBounds(kind));
    broadcast();
    panel.show();
    panel.setAlwaysOnTop(true, 'screen-saver');
    panel.focus();
    try {
      if (kind === 'start' || kind === 'switcher') {
        const data = await bridge.request(kind === 'start' ? 'list-apps' : 'list-windows');
        if (revision !== panelVersion || disposed) return;
        if (kind === 'start') model.apps = data;
        else model.windows = data;
        broadcast();
      }
    } catch (error) {
      if (!disposed && revision === panelVersion) {
        model.error = 'Windows apps are temporarily unavailable.';
        broadcast();
      }
    }
  }

  function workspaceAction(action, value) {
    if (!actions.has(action)) return false;
    if (action === 'open-app' && !builtIn.has(value)) return false;
    if ((action === 'open-draft' || action === 'dismiss-notice') &&
        typeof value !== 'string') return false;
    if (action === 'power' && !['sleep', 'shutdown', 'restart', 'refresh'].includes(value)) return false;
    if (action === 'settings-page' && !['taskbar-settings', 'personalization-settings'].includes(value)) return false;
    if (action === 'setting') {
      const key = value?.key;
      const next = value?.value;
      if (!settingIds.has(key) || (key === 'brightness' && !(typeof next === 'number' && next >= 45 && next <= 100)) ||
          (key === 'volume' && !(typeof next === 'number' && next >= 0 && next <= 1)) ||
          (key === 'language' && !['en', 'hi', 'or'].includes(next)) ||
          (['quiet', 'dnd'].includes(key) && typeof next !== 'boolean')) return false;
    }
    if (['focus', 'open-app', 'open-draft', 'power', 'cirrus', 'settings-page', 'focus-lock'].includes(action)) {
      hidePanel();
      onWorkspaceFocus();
    }
    send(workspace, 'stillvoice:overlay:workspace-action', { action, value });
    return true;
  }

  async function request(action, value) {
    if (!model.active) return false;
    if (model.panel === 'lock' && !['unlock', 'disconnect'].includes(action)) return false;
    switch (action) {
      case 'panel': return openPanel(value, true);
      case 'dismiss': return hidePanel();
      case 'unlock': return hidePanel(true);
      case 'model': return model;
      case 'disconnect': return nativeCommand('disconnect');
      case 'launch-app':
        if (!model.apps.some(app => app.id === value)) return false;
        return nativeCommand('launch-app', value);
      case 'activate-window':
        if (!model.windows.some(win => win.id === value)) return false;
        return nativeCommand('activate-window', value);
      default: return workspaceAction(action, value);
    }
  }

  async function nativeCommand(command, id) {
    try {
      await bridge.request(command, id ? { id } : undefined);
      if (id) hidePanel();
      return true;
    } catch (error) {
      model.error = command === 'disconnect' ? 'Windows could not disconnect this session.' :
        error.message === 'foreground-denied' ? 'Windows kept the current foreground app. You can select the window directly.' :
          'This Windows app or window is unavailable.';
      broadcast();
      return false;
    }
  }

  function onEvent(message) {
    switch (message.event) {
      case 'open-start': void openPanel('start', true); break;
      case 'open-window-switcher': void openPanel('switcher'); break;
      case 'show-lock-screen': void openPanel('lock'); break;
      case 'windows-changed': model.windows = message.data; broadcast(); break;
      case 'disconnect-failed':
        model.error = 'Windows could not disconnect this session.';
        broadcast();
        break;
    }
  }

  async function start() {
    try {
      if (!sid) throw new Error('No demo account SID was supplied.');
      bridge = superviseSysBridge({
        executable, args: ['--overlay', '--demo-sid', sid, '--owner-pid', String(process.pid)],
        onFailure: fallback, onEvent, onDiagnostic: text => console.error('SysBridge:', text),
        startupMs: 12_000,
      });
      const loaded = [dock.loadURL(origin + '/overlay.html#dock'), panel.loadURL(origin + '/overlay.html#panel')];
      await Promise.all([bridge.ready, ...loaded]);
      if (disposed || !live(workspace)) return false;
      workspace.setBounds(area);
      // Electron owns visibility so Chromium paints both surfaces. SysBridge only positions the HWNDs.
      workspace.showInactive();
      dock.showInactive();
      dock.setAlwaysOnTop(true, 'screen-saver');
      const handle = win => win.getNativeWindowHandle().readBigUInt64LE(0).toString();
      try {
        await bridge.request('arm', { workspace: handle(workspace), dock: handle(dock) });
      } catch (error) {
        console.error('StillVoice requested dock geometry (DIPs):', JSON.stringify({
          dock: dockBounds, display: area, scaleFactor: display.scaleFactor,
        }));
        throw error;
      }
      if (disposed) return false;
      model.active = true;
      screen.on('display-removed', onDisplayRemoved);
      screen.on('display-metrics-changed', onDisplayChanged);
      send(workspace, 'stillvoice:overlay:active', true);
      broadcast();
      return true;
    } catch (error) { fallback(error); return false; }
  }

  panel.on('blur', () => hidePanel());
  for (const win of [dock, panel]) {
    win.on('unresponsive', () => fallback(new Error('An overlay window stopped responding.')));
    win.on('closed', () => fallback(new Error('An overlay window closed.')));
    win.webContents.on('render-process-gone', () => fallback(new Error('An overlay renderer exited.')));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('will-attach-webview', event => event.preventDefault());
  }

  return {
    start, close, fallback, isSurface, request, nativeCommand, openPanel,
    get active() { return model.active; },
    get model() { return model; },
    publish(snapshot) {
      if (JSON.stringify(model.workspace) === JSON.stringify(snapshot)) return;
      model.workspace = snapshot;
      if (model.active) broadcast();
    },
  };
}
