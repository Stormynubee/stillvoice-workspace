import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Moon, Power, RotateCcw } from 'lucide-react';
import { accents, menuPosition, wallpapers } from './core/desktop-preferences.mjs';
import { findRecord, storeRecord } from './tools/tool-shared.js';

const wallpaperRecord = 'custom';

export function useCustomWallpaper() {
  const [image, setImage] = useState(null);
  const [name, setName] = useState('');
  useEffect(() => {
    let mounted = true;
    findRecord('wallpapers', wallpaperRecord).then(file => {
      if (mounted && file?.blob instanceof Blob) {
        setImage(file.blob);
        setName(file.name);
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!image) return;
    const source = URL.createObjectURL(image);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [image]);
  async function save(file) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024)
      throw new Error('Choose a JPG, PNG, or WebP image under 12 MB.');
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      const ratio = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      const painter = canvas.getContext('2d', { alpha: false });
      painter.fillStyle = '#e8e9df';
      painter.fillRect(0, 0, canvas.width, canvas.height);
      painter.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .87));
      if (!blob) throw new Error('The image could not be saved.');
      await storeRecord('wallpapers', { id: wallpaperRecord, blob, name: file.name, createdAt: Date.now() });
      setImage(blob);
      setName(file.name);
    } finally {
      bitmap.close();
    }
  }
  return { url, name, save };
}

export function Personalization({ preferences, settings, custom, t }) {
  const [feedback, setFeedback] = useState('');
  const [loading, setLoading] = useState(false);
  const picker = useRef(null);
  const selected = preferences.wallpaper === 'custom' && !custom.url ? 'lake' : preferences.wallpaper;
  async function importWallpaper(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || loading) return;
    setLoading(true);
    setFeedback('');
    try {
      await custom.save(file);
      settings('wallpaper', 'custom');
    } catch (error) {
      setFeedback(error.message);
    } finally {
      setLoading(false);
    }
  }
  return <section className="personalization-page">
    <h2>{t('Wallpaper')}</h2>
    <div className="wallpaper-grid" aria-label={t('Wallpaper')} role="group">
      {wallpapers.map(item => <WallpaperChoice key={item.id} item={item} current={selected} settings={settings} t={t}/>)}
      {custom.url && <WallpaperChoice item={{ id: 'custom', name: custom.name }} current={selected} settings={settings} t={t} url={custom.url}/>}
    </div>
    <div className="wallpaper-upload">
      <input type="file" hidden ref={picker} aria-label={t('Choose an image')} accept="image/png,image/jpeg,image/webp" onChange={importWallpaper}/>
      <button className="button" data-gesture disabled={loading} onClick={() => picker.current?.click()}><ImagePlus size={18}/>{t('Choose an image')}</button>
      {feedback && <p role="status">{t(feedback)}</p>}
    </div>
    <div className="shell-columns">
      <label className="shell-field">{t('Wallpaper fit')}<select value={preferences.wallpaperPosition} onChange={e => settings('wallpaperPosition', e.target.value)}>
        <option value="fill">{t('Fill')}</option><option value="fit">{t('Fit')}</option><option value="center">{t('Center')}</option>
      </select></label>
      <label className="shell-field">{t('Accent color')}<select value={preferences.accent} onChange={e => settings('accent', e.target.value)}>
        {accents.map(item => <option key={item.id} value={item.id}>{t(item.name)}</option>)}
      </select></label>
    </div>
  </section>;
}

function WallpaperChoice({ item, current, settings, t, url }) {
  return <button data-gesture className="wallpaper-choice" aria-pressed={current === item.id} onClick={() => settings('wallpaper', item.id)}>
    <span className="wallpaper-preview" data-wallpaper={item.id} style={url ? { '--wallpaper-image': `url("${url}")` } : undefined}/>
    <span>{t(item.name)}{current === item.id && <Check size={16} aria-hidden="true"/>}</span>
  </button>;
}

export function PowerChoices({ run, t }) {
  return <div className="start-power" role="group" aria-label={t('Power')}>
    <button type="button" data-gesture onClick={() => run('sleep')}><Moon size={17}/>{t('Sleep')}</button>
    <button type="button" data-gesture onClick={() => run('restart')}><RotateCcw size={17}/>{t('Restart')}</button>
    <button type="button" data-gesture onClick={() => run('shutdown')}><Power size={17}/>{t('Shut down')}</button>
  </div>;
}

export function PowerScreen({ power, wake, t, formatDate }) {
  const surface = useRef(null);
  useLayoutEffect(() => { surface.current?.focus({ preventScroll: true }); }, [power]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (power !== 'sleep') return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [power]);
  const shutdown = power === 'shutdown';
  const sleep = power === 'sleep';
  const label = shutdown ? t('Workspace shut down. Press Ctrl and period to wake.')
    : sleep ? t('Sleep mode') : t(power === 'refresh' ? 'Refreshing workspace…' : 'Restarting workspace…');
  return <section className={'power-screen power-' + power} ref={surface} tabIndex={-1} aria-label={label}>
    {!shutdown && (sleep ? <>
      <Moon size={24} aria-hidden="true"/>
      <time>{formatDate(now, { hour: 'numeric', minute: '2-digit' })}</time>
      <p>{formatDate(now, { dateStyle: 'full' })}</p>
      <button type="button" onClick={wake}>{t('Wake workspace')}</button>
    </> : <>
      <img src="/mark.svg" width="52" height="52" alt=""/>
      <p role="status">{label}</p>
      <span className="power-progress" aria-hidden="true"/>
    </>)}
  </section>;
}

export function ContextMenu({ menu, items, close, t }) {
  const panel = useRef(null);
  useLayoutEffect(() => {
    const node = panel.current;
    function position() {
      const bounds = node.getBoundingClientRect();
      const location = menuPosition(menu.x, menu.y, innerWidth, innerHeight, bounds.width, bounds.height);
      node.style.left = location.left + 'px';
      node.style.top = location.top + 'px';
    }
    position();
    node.querySelector('button')?.focus({ preventScroll: true });
    addEventListener('resize', position);
    return () => removeEventListener('resize', position);
  }, [menu]);
  function navigate(event) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      close();
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        menu.trigger?.focus({ preventScroll: true });
      }
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...panel.current.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }
  return <>
    <div className="context-dismiss" onPointerDown={close} onContextMenu={event => { event.preventDefault(); close(); }}/>
    <div ref={panel} className="desktop-context-menu" role="menu" aria-label={menu.kind === 'taskbar' ? t('Taskbar menu') : t('Desktop menu')} onKeyDown={navigate}>
      {items.map(({ label, icon: Icon, action }) => <button key={label} type="button" role="menuitem" data-gesture onClick={() => {
        close();
        action();
      }}><Icon size={17} aria-hidden="true"/>{t(label)}</button>)}
    </div>
  </>;
}
