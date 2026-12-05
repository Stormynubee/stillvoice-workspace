import { useLayoutEffect, useRef, useState } from 'react';
import { createInitialState, draftOf, editDocument } from '../core/workspace.mjs';
import { practiceResult, typingLanguage } from '../core/accessible-typing.mjs';
import { keyboardLayouts } from './keyboard-layouts.mjs';
import GestureKeyboard from './GestureKeyboard.jsx';

function emptyPractice() {
  const state = createInitialState();
  return { ...state, drafts: [{ ...state.drafts[0], body: '', selectionStart: 0, selectionEnd: 0 }] };
}

export default function TypingPractice({ media, locale, preferences, setPreference, blocked, onWrite }) {
  const [test, setTest] = useState(emptyPractice);
  const [began, setBegan] = useState(null);
  const [result, setResult] = useState(null);
  const [targetLanguage, setTargetLanguage] = useState(null);
  const [selections, setSelections] = useState(0);
  const active = began !== null;
  const currentLanguage = typingLanguage(preferences.typingLanguage || locale);
  const language = targetLanguage ?? currentLanguage;
  const phrase = keyboardLayouts[language].sample;
  const draft = draftOf(test);
  const field = useRef(null);
  useLayoutEffect(() => {
    field.current?.setSelectionRange(draft.selectionStart, draft.selectionEnd);
  }, [draft.selectionStart, draft.selectionEnd, draft.body]);
  function change(action, count = false) {
    if (!active) return;
    setTest(previous => editDocument(previous, action));
    if (count && action.type !== 'select') setSelections(previous => previous + 1);
  }
  function start() {
    setResult(null);
    setSelections(0);
    setTargetLanguage(currentLanguage);
    setTest(emptyPractice());
    setBegan(performance.now());
  }
  function finish() {
    setResult({ ...practiceResult(phrase, draft.body, performance.now() - began), selections });
    setBegan(null);
  }
  return <section className="app-page typing-practice">
    <header className="view-heading"><h1>Typing Practice</h1><button className="button" data-gesture onClick={onWrite}>Back to Write</button></header>
    <p className="soft">Try the same sentence with different inputs. Practice stays separate from your drafts.</p>
    <p className="practice-phrase" lang={language}>{phrase}</p>
    <div className="actions">
      <button className="button primary" data-gesture onClick={active ? finish : start}>{active ? 'Finish practice' : result ? 'Start again' : 'Start practice'}</button>
      {active && <button className="button" data-gesture onClick={() => { setBegan(null); setTest(emptyPractice()); }}>Cancel</button>}
    </div>
    {result && <div className="practice-result" role="status">
      <p><strong>{result.accuracy}%</strong><small>Accuracy</small></p>
      <p><strong>{result.wpm}</strong><small>Words per minute</small></p>
      <p><strong>{result.errors}</strong><small>Character differences</small></p>
      <p><strong>{result.selections}</strong><small>On-screen selections</small></p>
    </div>}
    {(active || result) && <textarea ref={field} aria-label="Practice text" value={draft.body} readOnly={!active} maxLength={400}
      onChange={event => change({ type: 'replace', body: event.currentTarget.value, start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd })}
      onSelect={event => change({ type: 'select', start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd })}/>}
    <GestureKeyboard draft={draft} onAction={action => change(action, true)}
      media={active ? media : undefined} locale={locale} preferences={preferences} setPreference={setPreference} blocked={blocked || !active}/>
  </section>;
}
