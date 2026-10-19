import { WebContentsView, session } from 'electron';
import { publicHttps } from '../server/workspace-input.mjs';

export function createWebReader(window, send, handleInput) {
  let view;
  let region;
  const restricted = session.fromPartition('stillvoice-web-reader');
  restricted.setPermissionCheckHandler(() => false);
  restricted.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  restricted.on('will-download', event => event.preventDefault());
  const hidden = () => view?.setVisible(false);

  function create() {
    if (view) return view.webContents;
    view = new WebContentsView({ webPreferences: {
      session: restricted, contextIsolation: true, sandbox: true, nodeIntegration: false,
      webSecurity: true, allowRunningInsecureContent: false, devTools: false,
    } });
    view.setBackgroundColor('#f7f4ef');
    window.contentView.addChildView(view);
    view.setVisible(false);
    const contents = view.webContents;
    const status = (problem = '') => send({ url: contents.getURL(), loading: contents.isLoadingMainFrame(),
      back: contents.navigationHistory.canGoBack(), forward: contents.navigationHistory.canGoForward(), problem });
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-attach-webview', event => event.preventDefault());
    const permit = (event, target) => {
      const destination = event.url ?? (typeof target === 'string' ? target : target?.url);
      if (!publicHttps(destination)) event.preventDefault();
    };
    contents.on('will-navigate', permit);
    contents.on('will-redirect', permit);
    contents.on('before-input-event', handleInput);
    contents.on('did-start-loading', () => status());
    contents.on('did-stop-loading', () => status());
    contents.on('did-navigate', () => status());
    contents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => {
      if (mainFrame && code !== -3) status('The page could not load. Check the address or network and try again.');
    });
    return contents;
  }

  function bounds(box) {
    region = box;
    if (!view || !box) return;
    const [width, height] = window.getContentSize();
    const x = Math.max(0, Math.min(width, Math.round(box.x)));
    const y = Math.max(0, Math.min(height, Math.round(box.y)));
    const frame = { x, y, width: Math.max(0, Math.min(width - x, Math.round(box.width))),
      height: Math.max(0, Math.min(height - y, Math.round(box.height))) };
    view.setBounds(frame);
    view.setVisible(frame.width > 0 && frame.height > 0);
  }

  return {
    async command(kind, value) {
      if (kind === 'hide') { region = undefined; hidden(); return true; }
      if (kind === 'bounds') {
        if (!value || !['x', 'y', 'width', 'height'].every(key => Number.isFinite(value[key]))) return false;
        bounds(value);
        return true;
      }
      if (kind === 'navigate') {
        const url = publicHttps(value);
        if (!url) return false;
        const contents = create();
        if (region) bounds(region);
        try { await contents.loadURL(url); return true; }
        catch { return false; }
      }
      if (!view) return false;
      const contents = view.webContents;
      if (kind === 'back' && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
      else if (kind === 'forward' && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
      else if (kind === 'reload' && publicHttps(contents.getURL())) contents.reload();
      else if (kind === 'stop') contents.stop();
      else return false;
      return true;
    },
    hide: hidden,
    close() { if (view && !view.webContents.isDestroyed()) view.webContents.close(); },
  };
}
