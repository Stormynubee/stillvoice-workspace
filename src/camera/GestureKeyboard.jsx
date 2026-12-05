import { useMemo, useState } from 'react';
import { ArrowBigUp, Delete, Space, Undo2 } from 'lucide-react';
import { completeWord, suggestWords, typingLanguage, typingLayout } from '../core/accessible-typing.mjs';
import { keyboardAction } from './controls.mjs';
import { commonSymbols, keyboardLayouts } from './keyboard-layouts.mjs';
import SwitchKeyboard from './SwitchKeyboard.jsx';
import './camera.css';
import './typing.css';

const empty = [];
const keyboardLanguages = [['en', 'English'], ['hi', 'हिन्दी'], ['or', 'ଓଡ଼ିଆ']];
const mark = /^\p{M}/u;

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
  const suggested = useMemo(() => suggestWords(draft, memory, language), [draft, memory, language]);
  const symbolGroups = [...commonSymbols, ...config.symbols];
  const current = (symbols ? symbolGroups : config.groups).find(item => item.label === group);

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
  const scanGroups = [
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
    return <button className="gesture-key" key={item.id} type="button" data-gesture onClick={item.action}>{item.label}</button>;
  };

  return <section className="gesture-keyboard accessible-typing" aria-label="Dwell keyboard">
    <div className="gesture-keyboard-heading">
      <h2>{mode === 'scan' ? 'Switch typing' : 'Dwell keyboard'}</h2>
      <p>{mode === 'scan' ? 'Select a group, then a key. The highlight advances on its own.' : 'Rest the pointer over a key or word to select it.'}</p>
    </div>
    <div className="typing-settings">
      <div className="segmented" role="group" aria-label="Typing layout">
        {[['grouped', 'Large groups'], ['full', 'Full keyboard'], ['scan', 'Switch scan']].map(([id, label]) =>
          <button type="button" key={id} data-gesture aria-pressed={mode === id} onClick={() => { back(); choose('typingLayout', id); }}>{label}</button>)}
      </div>
      <label>Typing language <select value={language} onChange={event => {
        back(); setUppercase(false); choose('typingLanguage', event.target.value);
      }}>{keyboardLanguages.map(([id, label]) => <option key={id} value={id} lang={id}>{label}</option>)}</select></label>
    </div>
    {mode === 'scan' ? <SwitchKeyboard key={language} groups={scanGroups} media={media} blocked={blocked}
      speed={prefs.scanSpeed ?? 900} setSpeed={value => choose('scanSpeed', value)}/>
      : <>
        {suggested.length > 0 && <div className="typing-predictions" role="group" aria-label="Word suggestions">
          {suggested.map(value => <button type="button" className="gesture-key" key={value} data-gesture onClick={() => complete(value)}>{value}</button>)}
        </div>}
        {phrases ? <div className="gesture-groups quick-phrases" aria-label="Quick phrases">
          {config.phrases.map(value => <button className="gesture-key" key={value} type="button" data-gesture onClick={() => phrase(value)}>{value}</button>)}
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
          {symbols && !current && <button className="gesture-key" type="button" data-gesture onClick={() => send('\n')}>New line</button>}
          {(current || symbols) && <button className="gesture-key" type="button" data-gesture onClick={() => current ? setGroup('') : setSymbols(false)}>Back to groups</button>}
        </div>}
        <div className="gesture-key-row gesture-key-actions">
          {language === 'en' && <button className="gesture-key" type="button" data-gesture aria-label="Shift" aria-pressed={uppercase} onClick={() => setUppercase(!uppercase)}>
            <ArrowBigUp size={18} aria-hidden="true"/>
          </button>}
          <button className="gesture-key" type="button" data-gesture onClick={() => send('undo')}><Undo2 size={16} aria-hidden="true"/> Undo</button>
          <button className="gesture-key gesture-key-space" type="button" data-gesture onClick={() => send('space')}><Space size={18} aria-hidden="true"/> Space</button>
          <button className="gesture-key" type="button" data-gesture aria-label="Backspace" onClick={() => send('backspace')}><Delete size={18} aria-hidden="true"/></button>
          <button className="gesture-key" type="button" data-gesture onClick={() => setPhrases(!phrases)}>Phrases</button>
        </div>
      </>}
  </section>;
}
