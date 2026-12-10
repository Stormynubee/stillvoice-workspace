import { useEffect, useRef, useState } from 'react';
import { companionCopy } from './copy.mjs';
import { NAME_SUGGESTIONS, SKIN_COLORS } from './schema.mjs';
import CompanionFigure from './Figure.jsx';
import { companionCall } from './client.js';

const SPECIES = [
  ['lamp-moth', 'Lamp-moth', 'A soft glow from the lakeshore.'],
  ['pebble-otter', 'Pebble otter', 'A small otter on warm stones.'],
  ['paper-heron', 'Paper heron', 'A folded bird, light as paper.'],
  ['monsoon-frog', 'Monsoon frog', 'A frog under the first rain.'],
];

export default function CompanionEditor({ language = 'en', initial, onDone, onLater, layout = 'card' }) {
  const say = label => companionCopy(language, label);
  const root = useRef(null);
  const armed = useRef(false);
  const [step, setStep] = useState('form');
  const [form, setForm] = useState(initial?.form === 'younger-self' ? 'younger-self' : initial?.form === 'pet' ? 'pet' : '');
  const [species, setSpecies] = useState(initial?.species || 'lamp-moth');
  const [palette, setPalette] = useState(initial?.palette || 'dusk');
  const [name, setName] = useState(initial?.name || '');
  const [typed, setTyped] = useState('');
  const [younger, setYounger] = useState(initial?.youngerSelf || {
    age: 8, hair: 'short', skin: 'honey', clothing: 'leaf', glasses: false, item: 'book',
  });
  const [scanning, setScanning] = useState(false);
  const [scanIndex, setScanIndex] = useState(0);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!armed.current) return;
    root.current?.querySelector('[data-companion-advance]')?.focus();
  }, [step]);

  useEffect(() => {
    if (!scanning) return undefined;
    const id = setInterval(() => {
      const nodes = [...(root.current?.querySelectorAll('[data-scan-choice]') || [])];
      setScanIndex(index => nodes.length ? (index + 1) % nodes.length : 0);
    }, 1400);
    return () => clearInterval(id);
  }, [scanning, step]);

  useEffect(() => {
    const nodes = [...(root.current?.querySelectorAll('[data-scan-choice]') || [])];
    nodes.forEach((node, index) => node.classList.toggle('is-scan-target', scanning && index === scanIndex));
  }, [scanIndex, scanning, step]);

  function advance(next) {
    armed.current = true;
    setScanning(false);
    setStep(next);
  }

  function selectScan() {
    const nodes = [...(root.current?.querySelectorAll('[data-scan-choice]') || [])];
    nodes[scanIndex]?.click();
  }

  async function finish(chosenName) {
    const payload = form === 'pet'
      ? { form: 'pet', species, palette, name: chosenName || name }
      : { form: 'younger-self', youngerSelf: younger, palette: 'dusk', name: chosenName || name || 'Little me' };
    const result = await companionCall(initial?.form === 'pet' || initial?.form === 'younger-self' ? 'update' : 'choose', payload);
    if (!result?.ok) { setMessage(result?.message || 'The companion could not be saved.'); return; }
    onDone?.(result);
  }

  const pendingName = useRef(initial?.name || '');
  const suggestion = NAME_SUGGESTIONS[species]?.[language] || NAME_SUGGESTIONS[species]?.en || 'Glow';
  function keepTyped(chosen) {
    pendingName.current = chosen;
    setName(chosen);
    if (form === 'pet') advance('palette');
    else void finish(chosen);
  }
  const scan = <div className="companion-scan">
    <button type="button" className="button" data-gesture onClick={() => setScanning(value => !value)}>{say(scanning ? 'Pause scanning' : 'Scan choices')}</button>
    <button type="button" className="button" data-gesture onClick={selectScan}>{say('Select highlight')}</button>
  </div>;

  return <div ref={root} className={'companion-editor layout-' + layout} aria-labelledby="companion-editor-title">
    <h2 id="companion-editor-title">{say(step === 'form' ? 'Who would you like beside you?' : step === 'name' ? 'Choose a name' : form === 'younger-self' ? 'Younger self' : 'Pet')}</h2>
    {step === 'form' && <div className="companion-choices">
      <button type="button" className="button" data-gesture data-scan-choice onClick={() => { setForm('pet'); advance('species'); }}>{say('Pet')}</button>
      <button type="button" className="button" data-gesture data-scan-choice onClick={() => { setForm('younger-self'); advance('body'); }}>{say('Younger self')}</button>
      {onLater && <button type="button" className="button" data-gesture data-scan-choice onClick={onLater}>{say('Not now')}</button>}
    </div>}
    {step === 'species' && <div className="companion-choices">
      {SPECIES.map(([id, label], index) => <button type="button" className="button" data-gesture data-scan-choice key={id}
        data-companion-advance={index === 0 ? '' : undefined} aria-pressed={species === id}
        onClick={() => { setSpecies(id); setName(''); advance('name'); }}>{say(label)}</button>)}
    </div>}
    {step === 'body' && <div className="companion-body">
      <CompanionFigure youngerSelf={younger} palette="dusk" label={say('This is you, a little earlier.')}/>
      <p>{say('This is you, a little earlier.')}</p>
      <Choice label={say('Age')} value={younger.age} options={[6, 7, 8, 9, 10, 11, 12].map(age => [age, String(age)])} onPick={age => setYounger({ ...younger, age })}/>
      <Choice label={say('Hair')} value={younger.hair} options={[['short', 'Short'], ['long', 'Long'], ['tied', 'Tied'], ['curls', 'Curls']]} say={say} onPick={hair => setYounger({ ...younger, hair })}/>
      <Choice label={say('Skin tone')} value={younger.skin} options={Object.keys(SKIN_COLORS).map(id => [id, id[0].toUpperCase() + id.slice(1)])} say={say} onPick={skin => setYounger({ ...younger, skin })} swatch={SKIN_COLORS}/>
      <Choice label={say('Clothing')} value={younger.clothing} options={[['leaf', 'Leaf'], ['dusk', 'Dusk'], ['indigo', 'Indigo'], ['clay', 'Clay']]} say={say} onPick={clothing => setYounger({ ...younger, clothing })}/>
      <Choice label={say('Glasses')} value={younger.glasses ? 'yes' : 'no'} options={[['yes', 'Yes'], ['no', 'No']]} say={say} onPick={glasses => setYounger({ ...younger, glasses: glasses === 'yes' })}/>
      <Choice label={say('Held item')} value={younger.item} options={[['book', 'Book'], ['kite', 'Kite'], ['pencil', 'Pencil']]} say={say} onPick={item => setYounger({ ...younger, item })}/>
      <button type="button" className="button primary" data-gesture data-companion-advance onClick={() => advance('name')}>{say('Next')}</button>
    </div>}
    {step === 'name' && <div className="companion-choices">
      <p>{say('Or type a name. You can skip this.')}</p>
      {form === 'pet' && <button type="button" className="button" data-gesture data-scan-choice data-companion-advance onClick={() => { pendingName.current = suggestion; setName(suggestion); advance('palette'); }}>{suggestion}</button>}
      {form === 'younger-self' && <button type="button" className="button" data-gesture data-scan-choice data-companion-advance onClick={() => { setName(say('Little me')); void finish(say('Little me')); }}>{say('Little me')}</button>}
      <label>{say('Your name')}<input aria-label={say('Your name')} maxLength={40} value={typed} onChange={event => setTyped(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && typed.trim()) { event.preventDefault(); keepTyped(typed.trim()); } }}/></label>
      <button type="button" className="button" data-gesture disabled={!typed.trim()} onClick={() => keepTyped(typed.trim())}>{say('Use typed name')}</button>
    </div>}
    {step === 'palette' && form === 'pet' && <div className="companion-choices">
      <CompanionFigure species={species} palette={palette} label={say(SPECIES.find(item => item[0] === species)?.[1] || 'Pet')}/>
      {['dusk', 'mist', 'leaf'].map(id => <button type="button" className="button" data-gesture data-scan-choice key={id} aria-pressed={palette === id} onClick={() => setPalette(id)}>{say(id[0].toUpperCase() + id.slice(1))}</button>)}
      <button type="button" className="button primary" data-gesture data-companion-advance onClick={() => void finish(pendingName.current || name || suggestion)}>{say('Done')}</button>
    </div>}
    {step !== 'form' && <button type="button" className="button" data-gesture onClick={() => {
      const back = { species: 'form', body: 'form', name: form === 'pet' ? 'species' : 'body', palette: 'name' };
      advance(back[step] || 'form');
    }}>{say('Back')}</button>}
    {message && <p role="status">{message}</p>}
    {scan}
  </div>;
}

function Choice({ label, value, options, onPick, say = text => text, swatch }) {
  return <fieldset>
    <legend>{label}</legend>
    <div className="companion-choices">
      {options.map(([id, text]) => <button type="button" className="button" data-gesture data-scan-choice key={id} aria-pressed={String(value) === String(id)} onClick={() => onPick(id)}>
        {swatch && <span className="companion-swatch" style={{ background: swatch[id] }} aria-hidden="true"/>}
        {say(text)}
      </button>)}
    </div>
  </fieldset>;
}
