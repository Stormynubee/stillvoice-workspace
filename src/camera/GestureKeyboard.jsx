import { useMemo, useState } from 'react';
import { ArrowBigUp, Delete, Space, Undo2 } from 'lucide-react';
import { completeWord, suggestWords, typingLanguage, typingLayout, MAX_SHORTCUT_TEXT,
  normalizeTypingShortcuts, typingShortcutAtCaret } from '../core/accessible-typing.mjs';
import { keyboardAction } from './controls.mjs';
import { commonSymbols, keyboardLayouts } from './keyboard-layouts.mjs';
import SwitchKeyboard from './SwitchKeyboard.jsx';
import TypingShortcuts from './TypingShortcuts.jsx';
import './camera.css';
import './typing.css';

const empty = [];
const keyboardLanguages = [['en', 'English'], ['hi', 'हिन्दी'], ['or', 'ଓଡ଼ିଆ']];
const mark = /^\p{M}/u;

function CameraTypingControls({ media, blocked }) {
  const { visual, mode, motionPaused, inputEnabled, canEnableMotion } = media;
  const gaze = mode === 'gaze';
  const tracking = media.trackingStatus === 'active' && media.trackingSignal === 'ready';
  const checks = visual.readiness.gaze;
  const liveBlock = media.trackingSignal === 'slow'
    ? 'Tracking is too slow for selection. Switch scan remains available.'
    : media.trackingSignal === 'iris'
      ? 'Gaze needs a clear view of both eyes. Switch scan remains available.'
      : media.trackingSignal === 'eyes'
        ? 'Both eyes need to be visible before gaze or blink selection can start.'
        : '';
  const readinessHint = gaze && !checks
    ? 'Calibrate gaze before selection. Switch scan remains available.'
    : gaze && visual.confirmation !== 'blink' && !visual.readiness.eyes
      ? 'Confirm open eyes before gaze selection. Switch scan remains available.'
      : '';
  const motionLabel = !inputEnabled ? 'Enable motion input' : motionPaused ? 'Resume motion input' : 'Pause motion input';

  function toggle() {
    if (inputEnabled) media.setMotionPaused(!motionPaused);
    else media.setInputEnabled(true);
  }
  function check() {
    if (gaze) {
      media.setMotionPaused(true);
      visual.start(checks ? 'drift' : 'gaze');
    } else {
      media.calibrate();
    }
  }

  return <div className="typing-motion" role="group" aria-label="Camera typing controls">
    <div className="actions">
      <button type="button" className="button" data-gesture data-gesture-while-paused
        disabled={blocked || ((!inputEnabled || motionPaused) && !canEnableMotion)} onClick={toggle}>{motionLabel}</button>
      <button type="button" className="button" data-gesture data-gesture-while-paused disabled={blocked || !tracking}
        onClick={check}>{gaze ? (checks ? 'Check gaze alignment' : 'Calibrate gaze') : 'Recenter pointer'}</button>
    </div>
    {(liveBlock || visual.notice || motionPaused || !canEnableMotion) && <p className="soft" role="status">
      {liveBlock || visual.notice || (motionPaused ? 'Motion input paused.' : readinessHint || 'Switch scan is available if camera input is unavailable.')}
    </p>}
  </div>;
}

export default function GestureKeyboard({ onAction, draft, memory = empty, media, locale = 'en', preferences = {}, setPreference, blocked }) {
  const [local, setLocal] = useState({});
  const choose = (name, value) => setPreference ? setPreference(name, value) : setLocal(old => ({ ...old, [name]: value }));
  const prefs = setPreference ? preferences : local;
  const language = typingLanguage(prefs.typingLanguage || locale);
  const mode = typingLayout(prefs.typingLayout);
  const config = keyboardLayouts[language];
  const [uppercase, setUppercase] = useState(false);
  const [group, setGroup] = useState('');
  const [symbols, setSymbols] = useState(false);
  const [phrases, setPhrases] = useState(false);
  const [review, setReview] = useState(null);
  const suggested = useMemo(() => suggestWords(draft, memory, language), [draft, memory, language]);
  const symbolGroups = [...commonSymbols, ...config.symbols];
  const current = (symbols ? symbolGroups : config.groups).find(item => item.label === group);
  const shortcuts = useMemo(() => normalizeTypingShortcuts(prefs.typingShortcuts), [prefs.typingShortcuts]);
  const shortcut = typingShortcutAtCaret(draft, shortcuts);
  const reviewIsCurrent = review && shortcut && review.code === shortcut.code && review.text === shortcut.text &&
    review.start === shortcut.start && review.end === shortcut.end &&
    review.target.id === shortcut.target.id && review.target.revision === shortcut.target.revision;
  const canInsert = !blocked && reviewIsCurrent && Boolean(review.expansion.trim());

  function reviewShortcut() {
    if (shortcut && !blocked) setReview({ ...shortcut, expansion: shortcut.text });
  }
  function closeReview() { setReview(null); }
  function insertReview() {
    if (!canInsert) return;
    const { target, start, end, expansion } = review;
    onAction({ type: 'replace-range', target, start, end, text: expansion.trim() });
    closeReview();
  }

  function back() {
    setSymbols(false);
    setGroup('');
    setPhrases(false);
  }
  function send(key, caps = uppercase) {
    onAction(keyboardAction(key, caps));
    if (caps && /^[a-z]$/.test(key)) setUppercase(false);
    back();
  }
  function complete(value) {
    const action = completeWord(draft, value, language);
    if (action) onAction(action);
    back();
  }
  function phrase(value) {
    send(value + ' ', false);
  }
  const keyOption = (letter, index) => ({
    id: letter + ':' + index,
    label: mark.test(letter) ? '◌' + letter : uppercase ? letter.toUpperCase() : letter,
    action: () => send(letter),
  });
  const scanGroups = review ? [
    ...(canInsert ? [{ id: 'expand', label: 'Insert reviewed text', action: insertReview }] : []),
    { id: 'cancel-expand', label: 'Cancel shortcut review', action: closeReview },
  ] : [
    ...(shortcut ? [{ id: 'review-expansion', label: 'Review shortcut ' + shortcut.code, action: reviewShortcut }] : []),
    ...(suggested.length ? [{ id: 'words', label: 'Words', keys: suggested.map(value => ({ id: value, label: value, action: () => complete(value) })) }] : []),
    ...config.scan.map(item => ({ id: item.label, label: item.label, keys: item.keys.map(keyOption) })),
    { id: 'edit', label: 'Editing', keys: [
      { id: 'space', label: 'Space', action: () => send('space') },
      { id: 'backspace', label: 'Backspace', action: () => send('backspace') },
      { id: 'new-line', label: 'New line', action: () => send('\n') },
      { id: 'undo', label: 'Undo', action: () => send('undo') },
      ...(language === 'en' ? [{ id: 'shift', label: uppercase ? 'Lowercase' : 'Uppercase', action: () => setUppercase(value => !value) }] : []),
    ] },
    { id: 'symbols', label: 'Symbols', keys: symbolGroups.map(item => ({ id: item.label, label: item.label, keys: item.keys.map(keyOption) })) },
    { id: 'phrases', label: 'Quick phrases', keys: config.phrases.map(value => ({ id: value, label: value, action: () => phrase(value) })) },
  ];
  const key = (value, index) => {
    const item = keyOption(value, index);
    return <button className="gesture-key" key={item.id} type="button" data-gesture data-gesture-dwell="typing" onClick={item.action}>{item.label}</button>;
  };

  return <section className="gesture-keyboard accessible-typing" aria-label="Dwell keyboard">
    <div className="gesture-keyboard-heading">
      <h2>{mode === 'scan' ? 'Switch typing' : 'Dwell keyboard'}</h2>
      <p>{mode === 'scan' ? 'Select a group, then a key. The highlight advances on its own.'
        : media?.inputEnabled && media.mode !== 'hand' && media.visual.confirmation === 'blink'
          ? 'Look at a key, close both eyes briefly, then reopen to select it.' : 'Rest the pointer over a key or word to select it.'}</p>
    </div>
    {media?.enabled && media.mode !== 'off' && <CameraTypingControls media={media} blocked={blocked}/>}
    <div className="typing-settings">
      <div className="segmented" role="group" aria-label="Typing layout">
        {[['grouped', 'Large groups'], ['full', 'Full keyboard'], ['scan', 'Switch scan']].map(([id, label]) =>
          <button type="button" key={id} data-gesture aria-pressed={mode === id} onClick={() => { back(); choose('typingLayout', id); }}>{label}</button>)}
      </div>
      <label>Typing language <select value={language} onChange={event => {
        back(); setUppercase(false); choose('typingLanguage', event.target.value);
      }}>{keyboardLanguages.map(([id, label]) => <option key={id} value={id} lang={id}>{label}</option>)}</select></label>
    </div>
    <TypingShortcuts shortcuts={shortcuts} onSave={value => choose('typingShortcuts', value)}/>
    {review ? <section className="shortcut-review" aria-label="Review expansion">
      <label>Review expansion <textarea rows={3} maxLength={MAX_SHORTCUT_TEXT} value={review.expansion}
        onChange={event => setReview({ ...review, expansion: event.target.value })}/></label>
      {!reviewIsCurrent && <p className="soft" role="status">The draft or shortcut changed. Close this review and choose the shortcut again.</p>}
      <div className="actions">
        <button type="button" className="button primary" data-gesture data-gesture-dwell="editing"
          disabled={!canInsert} onClick={insertReview}>Insert expansion</button>
        <button type="button" className="button" data-gesture onClick={closeReview}>Cancel review</button>
      </div>
    </section> : shortcut && mode !== 'scan' && <div className="actions">
      <button type="button" className="button" data-gesture disabled={blocked} onClick={reviewShortcut}>Review shortcut {shortcut.code}</button>
    </div>}
    {mode === 'scan' ? <SwitchKeyboard key={language} groups={scanGroups} media={media} blocked={blocked}
      speed={prefs.scanSpeed ?? 900} setSpeed={value => choose('scanSpeed', value)}/>
      : <>
        {suggested.length > 0 && <div className="typing-predictions" role="group" aria-label="Word suggestions">
          {suggested.map(value => <button type="button" className="gesture-key" key={value} data-gesture data-gesture-dwell="typing" onClick={() => complete(value)}>{value}</button>)}
        </div>}
        {phrases ? <div className="gesture-groups quick-phrases" aria-label="Quick phrases">
          {config.phrases.map(value => <button className="gesture-key" key={value} type="button" data-gesture data-gesture-dwell="typing" onClick={() => phrase(value)}>{value}</button>)}
          <button className="gesture-key" type="button" data-gesture onClick={back}>Back to keyboard</button>
        </div>
        : mode === 'full' && !symbols ? <div className="full-keyboard" aria-label="Full keyboard">
          {config.rows.map((row, i) => <div className="full-key-row" key={i}>{row.map(key)}</div>)}
          <button className="gesture-key" type="button" data-gesture onClick={() => setSymbols(true)}>123…</button>
        </div>
        : <div className="gesture-groups" aria-label={current ? 'Choose a character' : 'Choose a group'}>
          {current ? current.keys.map(key) : (symbols ? symbolGroups : config.groups).map(item =>
            <button className="gesture-key" type="button" key={item.label} data-gesture onClick={() => setGroup(item.label)}>{item.label}</button>)}
          {!symbols && !current && <button className="gesture-key" type="button" data-gesture onClick={() => setSymbols(true)}>123…</button>}
          {symbols && !current && <button className="gesture-key" type="button" data-gesture data-gesture-dwell="typing" onClick={() => send('\n')}>New line</button>}
          {(current || symbols) && <button className="gesture-key" type="button" data-gesture onClick={() => current ? setGroup('') : setSymbols(false)}>Back to groups</button>}
        </div>}
        <div className="gesture-key-row gesture-key-actions">
          {language === 'en' && <button className="gesture-key" type="button" data-gesture aria-label="Shift" aria-pressed={uppercase} onClick={() => setUppercase(!uppercase)}>
            <ArrowBigUp size={18} aria-hidden="true"/>
          </button>}
          <button className="gesture-key" type="button" data-gesture data-gesture-dwell="editing" onClick={() => send('undo')}><Undo2 size={16} aria-hidden="true"/> Undo</button>
          <button className="gesture-key gesture-key-space" type="button" data-gesture data-gesture-dwell="typing" onClick={() => send('space')}><Space size={18} aria-hidden="true"/> Space</button>
          <button className="gesture-key" type="button" data-gesture data-gesture-dwell="editing" aria-label="Backspace" onClick={() => send('backspace')}><Delete size={18} aria-hidden="true"/></button>
          <button className="gesture-key" type="button" data-gesture onClick={() => setPhrases(!phrases)}>Phrases</button>
        </div>
      </>}
  </section>;
}
