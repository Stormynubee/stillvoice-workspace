import { useEffect, useState } from 'react';
import { companionCopy } from './copy.mjs';
import { companionCall } from './client.js';
import { SAFETY_CARD } from './safety/check.mjs';
import GestureKeyboard from '../camera/GestureKeyboard.jsx';

const PROVIDERS = [
  ['off', 'Off'],
  ['command-code', 'Command Code'],
  ['openai', 'OpenAI-compatible'],
  ['anthropic', 'Anthropic'],
  ['gemini', 'Google Gemini'],
  ['ollama', 'Ollama on this PC'],
  ['lmstudio', 'LM Studio on this PC'],
];

export function BrainSettings({ language = 'en' }) {
  const say = label => companionCopy(language, label);
  const [brain, setBrain] = useState(null);
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [key, setKey] = useState('');
  const [cap, setCap] = useState(300);
  const [maxWords, setMaxWords] = useState(80);
  const [nickname, setNickname] = useState('');
  const [models, setModels] = useState([]);
  const [notice, setNotice] = useState('');
  async function refresh() {
    const status = await companionCall('brainStatus');
    if (!status?.provider) return;
    setBrain(status);
    setModel(status.model || '');
    setBaseUrl(status.baseUrl || 'https://api.openai.com/v1');
    setCap(status.monthlyCap || 300);
    setMaxWords(status.maxWords || 80);
    setNickname(status.nickname || '');
  }
  useEffect(() => { void refresh(); }, []);
  if (!brain) return null;
  async function save(extra = {}) {
    const result = await companionCall('brainSave', {
      provider: brain.provider, model, baseUrl, monthlyCap: Number(cap), maxWords: Number(maxWords),
      nickname, cloudOff: brain.cloudOff, ...(key.trim() ? { key: key.trim() } : {}), ...extra,
    });
    setKey('');
    setNotice(result?.ok ? 'Saved.' : (result?.message || 'Could not save.'));
    await refresh();
  }
  return <section className="companion-brain" aria-label={say('Companion brain')}>
    <h3>{say('Brain')}</h3>
    <p>{say('This is not a crisis service and it is not monitored.')}</p>
    <label>{say('Provider')}<select aria-label={say('Provider')} value={brain.provider} onChange={event => setBrain({ ...brain, provider: event.target.value })}>
      {PROVIDERS.map(([id, label]) => <option key={id} value={id}>{say(label)}</option>)}
    </select></label>
    {brain.provider === 'command-code' && <p>Uses the Command Code key saved in Connect. There is no second key.</p>}
    {(brain.provider === 'ollama' || brain.provider === 'lmstudio') && <p>{brain.localLabel}</p>}
    {brain.provider === 'openai' && <label>{say('Base URL')}<input aria-label={say('Base URL')} value={baseUrl} onChange={event => setBaseUrl(event.target.value)}/></label>}
    <label>{say('Model')}<input aria-label={say('Model')} value={model} onChange={event => setModel(event.target.value)} placeholder={say('Type a model id')}/></label>
    {models.length > 0 && <label>{say('Pick a model')}<select aria-label={say('Pick a model')} value={model} onChange={event => setModel(event.target.value)}>
      <option value="">{say('Type a model id')}</option>
      {models.map(id => <option key={id} value={id}>{id}</option>)}
    </select></label>}
    {brain.provider !== 'off' && brain.provider !== 'ollama' && brain.provider !== 'lmstudio' && brain.provider !== 'command-code' &&
      <label>{say('Key')}<input aria-label={say('Key')} type="password" autoComplete="off" value={key} onChange={event => setKey(event.target.value)}
        placeholder={brain.keySaved ? 'Key saved' : say('Key')}/></label>}
    {brain.keySaved && brain.provider !== 'command-code' && <p role="status">Key saved</p>}
    <label>{say('Your nickname, optional')}<input aria-label={say('Your nickname, optional')} value={nickname} onChange={event => setNickname(event.target.value)} maxLength={40}/></label>
    <label>{say('Monthly request cap')}<input aria-label={say('Monthly request cap')} type="number" min={1} max={5000} value={cap} onChange={event => setCap(event.target.value)}/></label>
    <label>{say('Max reply length')}<input aria-label={say('Max reply length')} type="number" min={20} max={80} value={maxWords} onChange={event => setMaxWords(event.target.value)}/></label>
    <label className="setting-row">{say('Send nothing to the cloud')}<input type="checkbox" data-gesture checked={brain.cloudOff} onChange={event => setBrain({ ...brain, cloudOff: event.target.checked })}/></label>
    <div className="companion-choices">
      <button type="button" className="button" data-gesture onClick={() => void save()}>{say('Save brain')}</button>
      <button type="button" className="button" data-gesture onClick={async () => {
        await save();
        const listed = await companionCall('brainModels');
        setModels(listed?.models || []);
      }}>{say('List models')}</button>
      <button type="button" className="button" data-gesture onClick={async () => {
        await save();
        const result = await companionCall('brainTest');
        setNotice(result?.message || 'Could not connect.');
      }}>{say('Test connection')}</button>
      <button type="button" className="button" data-gesture onClick={async () => {
        await companionCall('brainRemoveKey', { provider: brain.provider });
        setKey('');
        setNotice('Key removed.');
        await refresh();
      }}>{say('Remove key')}</button>
    </div>
    {notice && <p role="status">{notice}</p>}
  </section>;
}

export function QuestionCard({ language, question, appName, onClose }) {
  const say = label => companionCopy(language, label);
  const [answer, setAnswer] = useState('');
  const [reply, setReply] = useState(null);
  const [seen, setSeen] = useState('');
  const [keys, setKeys] = useState(false);
  const [safety, setSafety] = useState(null);
  const draft = { id: 'companion-answer', body: answer, selectionStart: answer.length, selectionEnd: answer.length, revision: 1, history: [] };
  async function send(text) {
    const spoken = (text || answer).trim();
    if (!spoken) return;
    const result = await companionCall('brainAsk', { message: spoken, appName, language, turns: [] });
    if (result?.code === 'safety') { setAnswer(''); setReply(null); setSafety(result.card || SAFETY_CARD); return; }
    setSafety(null);
    setReply(result);
    setAnswer('');
  }
  function type(action) {
    if (action?.type === 'insert') setAnswer(value => value + (action.text || ''));
    if (action?.type === 'space') setAnswer(value => value + ' ');
    if (action?.type === 'backspace') setAnswer(value => [...value].slice(0, -1).join(''));
  }
  function dictate() {
    const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = language === 'hi' ? 'hi-IN' : language === 'or' ? 'or-IN' : 'en-IN';
    recognition.onresult = event => setAnswer(event.results?.[0]?.[0]?.transcript || '');
    recognition.start();
  }
  if (safety) return <section className="companion-safety" aria-label={say('Support from a person')}>
    <h3>{safety.title}</h3>
    <p>{safety.body}</p>
    <p>{safety.adult}</p>
    <ul>{(safety.helplines || SAFETY_CARD.helplines).map(item => <li key={item.name}>{item.name}: {item.numbers.join(', ')}</li>)}</ul>
    <p>{safety.note}</p>
    <button type="button" className="button" data-gesture onClick={() => { setSafety(null); onClose?.(); }}>{say('Close')}</button>
  </section>;
  return <section className="companion-question" aria-label={say('A question')}>
    <p className="companion-source">Written by a person</p>
    <h3>{question.text}</h3>
    <div className="companion-choices">
      {question.quick.map(choice => <button type="button" className="button" data-gesture key={choice} onClick={() => void send(choice)}>{choice}</button>)}
    </div>
    <label>{say('Your answer')}<input aria-label={say('Your answer')} value={answer} maxLength={800} onChange={event => setAnswer(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void send(); } }}/></label>
    <div className="companion-choices">
      <button type="button" className="button" data-gesture onClick={() => void send()}>{say('Answer')}</button>
      <button type="button" className="button" data-gesture onClick={dictate}>{say('Dictate')}</button>
      <button type="button" className="button" data-gesture aria-pressed={keys} onClick={() => setKeys(value => !value)}>{say('Gesture keyboard')}</button>
      <button type="button" className="button" data-gesture onClick={async () => { await companionCall('brainSkip'); onClose?.(); }}>{say('Skip')}</button>
    </div>
    {keys && <GestureKeyboard onAction={type} draft={draft} locale={language}/>}
    {reply && <div className="companion-reply">
      <p className="companion-source">{reply.tag === 'ai' ? 'AI reply' : 'Written by a person'}</p>
      <p>{reply.text}</p>
      {reply.proposal && <div className="companion-choices">
        <p>Shall I remember that {reply.proposal}</p>
        <button type="button" className="button" data-gesture onClick={async () => {
          await companionCall('remember', { text: reply.proposal.startsWith('Remember') ? reply.proposal : `Remember that ${reply.proposal}` });
          setReply({ ...reply, proposal: '' });
        }}>{say('Yes, keep it')}</button>
        <button type="button" className="button" data-gesture onClick={() => setReply({ ...reply, proposal: '' })}>{say("No, don't keep it")}</button>
      </div>}
      <button type="button" className="button" data-gesture onClick={async () => {
        const result = await companionCall('brainSeen');
        setSeen(JSON.stringify({ desktop: result?.payload || {}, messaging: result?.messaging || null }, null, 2));
      }}>{say('What the AI sees')}</button>
      {seen && <pre className="companion-seen">{seen}</pre>}
    </div>}
  </section>;
}
