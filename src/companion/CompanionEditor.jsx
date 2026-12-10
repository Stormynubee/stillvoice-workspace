import { useEffect, useId, useRef, useState } from 'react';
import { companionCopy } from './copy.mjs';
import { CLOTHING_COLORS, HAIR, MOODS, NAME_SUGGESTIONS, OUTFITS, PALETTE_COLORS, PALETTES, SKIN_COLORS } from './schema.mjs';
import CompanionFigure, { CompanionScene } from './Figure.jsx';
import { companionCall } from './client.js';

export const SPECIES_CARDS = [
  ['lamp-moth', 'Lamp-moth', 'A soft glow from the lakeshore.'],
  ['pebble-otter', 'Pebble otter', 'A small otter on warm stones.'],
  ['paper-heron', 'Paper heron', 'A folded bird, light as paper.'],
  ['monsoon-frog', 'Monsoon frog', 'A frog under the first rain.'],
  ['reed-kingfisher', 'Reed kingfisher', 'A small bright bird on a bending reed.'],
  ['lotus-turtle', 'Lotus turtle', 'A slow turtle resting on a lotus leaf.'],
  ['shore-duckling', 'Shore duckling', 'A soft duckling at the edge of the water.'],
];
const HAIR_LABELS = { short: 'Short', long: 'Long', tied: 'Tied', curls: 'Curls', braids: 'Braids', bun: 'Bun', wavy: 'Wavy' };
const OUTFIT_LABELS = { tee: 'T-shirt', kurta: 'Kurta', frock: 'Frock', dungarees: 'Dungarees' };
const MOOD_LABELS = { calm: 'Calm', curious: 'Curious', glad: 'Glad', listening: 'Listening', sleepy: 'Sleepy' };
const DEFAULT_YOUNGER = { age: 8, hair: 'short', skin: 'honey', clothing: 'leaf', glasses: false, item: 'book', outfit: 'tee' };
const title = id => id[0].toUpperCase() + id.slice(1);
export const speciesLabel = id => SPECIES_CARDS.find(item => item[0] === id)?.[1] || 'Pet';

export default function CompanionEditor({ language = 'en', initial, onDone, onLater, layout = 'card' }) {
  const say = label => companionCopy(language, label);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const root = useRef(null);
  const armed = useRef(false);
  const [step, setStep] = useState('form');
  const [form, setForm] = useState(initial?.form === 'younger-self' ? 'younger-self' : initial?.form === 'pet' ? 'pet' : '');
  const [species, setSpecies] = useState(initial?.species || 'lamp-moth');
  const [peek, setPeek] = useState(null);
  const [palette, setPalette] = useState(initial?.palette || 'dusk');
  const [mood, setMood] = useState('calm');
  const [name, setName] = useState(initial?.name || '');
  const [typed, setTyped] = useState('');
  const [younger, setYounger] = useState({ ...DEFAULT_YOUNGER, ...(initial?.youngerSelf || {}) });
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
    if (scanning) nodes[scanIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [scanIndex, scanning, step]);

  function advance(next) {
    armed.current = true;
    setScanning(false);
    setPeek(null);
    setStep(next);
  }

  function selectScan() {
    const nodes = [...(root.current?.querySelectorAll('[data-scan-choice]') || [])];
    nodes[scanIndex]?.click();
  }

  async function finish(chosenName) {
    setMessage('');
    const payload = form === 'pet'
      ? { form: 'pet', species, palette, name: chosenName || name }
      : { form: 'younger-self', youngerSelf: younger, palette: 'dusk', name: chosenName || name || 'Little me' };
    const result = await companionCall(initial?.form === 'pet' || initial?.form === 'younger-self' ? 'update' : 'choose', payload).catch(() => null);
    if (!result?.ok) { setMessage(result?.message || 'The companion could not be saved.'); return; }
    onDone?.(result);
  }

  const pendingName = useRef(initial?.name || '');
  const shown = peek || species;
  const suggestion = NAME_SUGGESTIONS[species]?.[language] || NAME_SUGGESTIONS[species]?.en || 'Glow';
  const previewName = form === 'pet'
    ? (step === 'palette' ? pendingName.current || name || suggestion : NAME_SUGGESTIONS[shown]?.[language] || NAME_SUGGESTIONS[shown]?.en)
    : name || say('Little me');
  function keepTyped(chosen) {
    pendingName.current = chosen;
    setName(chosen);
    if (form === 'pet') advance('palette');
    else void finish(chosen);
  }
  const heading = say(step === 'form' ? 'Who would you like beside you?' : step === 'name' ? 'Choose a name' : form === 'younger-self' ? 'Younger self' : 'Pet');

  return <div ref={root} className={'companion-editor layout-' + layout + ' step-' + step} aria-labelledby={uid + 'title'} data-testid="companion-editor">
    <h2 id={uid + 'title'} className="companion-editor-title">{heading}</h2>
    <div className="companion-editor-body">
      {step !== 'form' && <Preview say={say} form={form} species={shown} palette={palette} younger={younger} mood={mood}
        name={previewName} onPalette={setPalette} onMood={setMood}/>}
      <div className="companion-editor-main">
        {step === 'form' && <FormStep say={say} uid={uid} onLater={onLater}
          onPet={() => { setForm('pet'); advance('species'); }} onYounger={() => { setForm('younger-self'); advance('body'); }}/>}
        {step === 'species' && <div className="companion-species-grid" role="group" aria-label={say('Pet')}>
          {SPECIES_CARDS.map(([id, label, description], index) => <button type="button" className="companion-species-card" data-gesture data-scan-choice key={id}
            data-companion-advance={index === 0 ? '' : undefined} aria-pressed={species === id} aria-label={say(label)} aria-describedby={uid + id}
            data-testid={'species-card-' + id} onFocus={() => setPeek(id)} onMouseEnter={() => setPeek(id)} onMouseLeave={() => setPeek(null)}
            onClick={() => { setSpecies(id); setName(''); advance('name'); }}>
            <img src={`/companion/card-${id}.webp`} alt="" width="384" height="384" decoding="async"/>
            <span className="companion-species-name">{say(label)}</span>
            <span className="companion-species-desc" id={uid + id}>{say(description)}</span>
          </button>)}
        </div>}
        {step === 'body' && <div className="companion-body">
          <p className="companion-hint">{say('This is you, a little earlier.')}</p>
          <Choice label={say('Age')} value={younger.age} options={[6, 7, 8, 9, 10, 11, 12].map(age => [age, String(age)])} onPick={age => setYounger({ ...younger, age })}/>
          <Choice label={say('Hair')} value={younger.hair} options={HAIR.map(id => [id, HAIR_LABELS[id]])} say={say} onPick={hair => setYounger({ ...younger, hair })}/>
          <Choice label={say('Outfit')} value={younger.outfit} options={OUTFITS.map(id => [id, OUTFIT_LABELS[id]])} say={say} onPick={outfit => setYounger({ ...younger, outfit })}/>
          <Choice label={say('Skin tone')} value={younger.skin} options={Object.keys(SKIN_COLORS).map(id => [id, title(id)])} say={say} onPick={skin => setYounger({ ...younger, skin })} swatch={SKIN_COLORS}/>
          <Choice label={say('Clothing')} value={younger.clothing} options={Object.keys(CLOTHING_COLORS).map(id => [id, title(id)])} say={say} onPick={clothing => setYounger({ ...younger, clothing })} swatch={CLOTHING_COLORS}/>
          <Choice label={say('Glasses')} value={younger.glasses ? 'yes' : 'no'} options={[['yes', 'Yes'], ['no', 'No']]} say={say} onPick={glasses => setYounger({ ...younger, glasses: glasses === 'yes' })}/>
          <Choice label={say('Held item')} value={younger.item} options={[['book', 'Book'], ['kite', 'Kite'], ['pencil', 'Pencil']]} say={say} onPick={item => setYounger({ ...younger, item })}/>
          <button type="button" className="button primary" data-gesture data-scan-choice data-companion-advance onClick={() => advance('name')}>{say('Next')}</button>
        </div>}
        {step === 'name' && <div className="companion-name">
          <p className="companion-hint">{say('Or type a name. You can skip this.')}</p>
          {form === 'pet' && <button type="button" className="button companion-name-pick" data-gesture data-scan-choice data-companion-advance onClick={() => { pendingName.current = suggestion; setName(suggestion); advance('palette'); }}>{suggestion}</button>}
          {form === 'younger-self' && <button type="button" className="button companion-name-pick" data-gesture data-scan-choice data-companion-advance onClick={() => { setName(say('Little me')); void finish(say('Little me')); }}>{say('Little me')}</button>}
          <label className="companion-field">{say('Your name')}<input aria-label={say('Your name')} maxLength={40} value={typed} onChange={event => setTyped(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && typed.trim()) { event.preventDefault(); keepTyped(typed.trim()); } }}/></label>
          <button type="button" className="button" data-gesture data-scan-choice disabled={!typed.trim()} onClick={() => keepTyped(typed.trim())}>{say('Use typed name')}</button>
        </div>}
        {step === 'palette' && form === 'pet' && <div className="companion-finish">
          <p className="companion-hint">{say(speciesLabel(species))} · {pendingName.current || name || suggestion}</p>
          <button type="button" className="button primary" data-gesture data-scan-choice data-companion-advance onClick={() => void finish(pendingName.current || name || suggestion)}>{say('Done')}</button>
        </div>}
      </div>
    </div>
    <div className="companion-editor-foot">
      {step !== 'form' && <button type="button" className="button" data-gesture data-scan-choice onClick={() => {
        const back = { species: 'form', body: 'form', name: form === 'pet' ? 'species' : 'body', palette: 'name' };
        advance(back[step] || 'form');
      }}>{say('Back')}</button>}
      <div className="companion-scan">
        <button type="button" className="button" data-gesture aria-pressed={scanning} onClick={() => setScanning(value => !value)}>{say(scanning ? 'Pause scanning' : 'Scan choices')}</button>
        <button type="button" className="button" data-gesture onClick={selectScan}>{say('Select highlight')}</button>
      </div>
    </div>
    {message && <p className="companion-error" role="status" data-testid="companion-editor-message">{message}</p>}
    <p className="companion-credit" data-testid="companion-art-credit">{say('Illustrations made with AI.')}</p>
  </div>;
}

function FormStep({ say, uid, onPet, onYounger, onLater }) {
  return <div className="companion-forms">
    <button type="button" className="companion-form-card" data-gesture data-scan-choice aria-label={say('Pet')} aria-describedby={uid + 'pet'} onClick={onPet} data-testid="form-card-pet">
      <span className="companion-form-art companion-form-pets" aria-hidden="true">
        <img src="/companion/card-pebble-otter.webp" alt="" width="384" height="384"/>
        <img src="/companion/card-shore-duckling.webp" alt="" width="384" height="384"/>
        <img src="/companion/card-reed-kingfisher.webp" alt="" width="384" height="384"/>
      </span>
      <span className="companion-species-name">{say('Pet')}</span>
      <span className="companion-species-desc" id={uid + 'pet'}>{say('A lakeshore creature beside your study.')}</span>
    </button>
    <button type="button" className="companion-form-card" data-gesture data-scan-choice aria-label={say('Younger self')} aria-describedby={uid + 'young'} onClick={onYounger} data-testid="form-card-younger">
      <CompanionScene className="companion-form-art">
        <CompanionFigure youngerSelf={DEFAULT_YOUNGER} palette="dusk"/>
      </CompanionScene>
      <span className="companion-species-name">{say('Younger self')}</span>
      <span className="companion-species-desc" id={uid + 'young'}>{say('This is you, a little earlier.')}</span>
    </button>
    {onLater && <button type="button" className="button companion-later" data-gesture data-scan-choice onClick={onLater}>{say('Not now')}</button>}
  </div>;
}

function Preview({ say, form, species, palette, younger, mood, name, onPalette, onMood }) {
  const pet = form === 'pet';
  return <section className="companion-live" aria-label={say('Preview')} data-testid="companion-live">
    <CompanionScene className="companion-live-scene">
      <CompanionFigure species={pet ? species : null} youngerSelf={pet ? null : younger} palette={pet ? palette : 'dusk'} mood={mood}
        label={pet ? say(speciesLabel(species)) : say('This is you, a little earlier.')}/>
    </CompanionScene>
    {name && <p className="companion-live-name" data-testid="companion-live-name">{name}</p>}
    {pet && <fieldset className="companion-option-row">
      <legend>{say('Colours')}</legend>
      <div className="companion-choices">
        {PALETTES.map(id => <button type="button" className="button companion-palette" data-gesture data-scan-choice key={id} aria-pressed={palette === id}
          data-testid={'palette-' + id} onClick={() => onPalette(id)}>
          <span className="companion-palette-dots" aria-hidden="true">
            {['fur', 'glow', 'belly'].map(part => <span key={part} className="companion-swatch" style={{ background: PALETTE_COLORS[id][part] }}/>)}
          </span>
          {say(title(id))}
        </button>)}
      </div>
    </fieldset>}
    <fieldset className="companion-option-row">
      <legend>{say('Mood preview')}</legend>
      <div className="companion-choices companion-moods">
        {MOODS.map(id => <button type="button" className="button companion-chip" data-gesture data-scan-choice key={id} aria-pressed={mood === id}
          data-testid={'mood-' + id} onClick={() => onMood(id)}>{say(MOOD_LABELS[id])}</button>)}
      </div>
    </fieldset>
  </section>;
}

function Choice({ label, value, options, onPick, say = text => text, swatch }) {
  return <fieldset className="companion-option-row">
    <legend>{label}</legend>
    <div className="companion-choices">
      {options.map(([id, text]) => <button type="button" className="button companion-chip" data-gesture data-scan-choice key={id} aria-pressed={String(value) === String(id)} onClick={() => onPick(id)}>
        {swatch && <span className="companion-swatch" style={{ background: swatch[id] }} aria-hidden="true"/>}
        {say(text)}
      </button>)}
    </div>
  </fieldset>;
}
