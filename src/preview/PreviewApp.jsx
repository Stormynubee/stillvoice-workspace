import { useEffect, useState } from 'react';
import CompanionDock from '../companion/Companion.jsx';
import CompanionEditor, { SPECIES_CARDS } from '../companion/CompanionEditor.jsx';
import CompanionFigure, { CompanionScene } from '../companion/Figure.jsx';
import { HAIR, MOODS, OUTFITS, PALETTES, SPECIES } from '../companion/schema.mjs';
import { useCompanionStatus } from '../companion/client.js';
import { DEMO_YOUNGER } from './fakeBridge.js';

function useControl(control) {
  const [, setTick] = useState(0);
  useEffect(() => control.subscribe(() => setTick(value => value + 1)), [control]);
  return control.state;
}

function Row({ label, children }) {
  return <fieldset className="harness-row"><legend>{label}</legend><div className="harness-buttons">{children}</div></fieldset>;
}

function Pick({ value, current, onPick, children, testId }) {
  return <button type="button" className="button" aria-pressed={String(value) === String(current)} data-testid={testId} onClick={() => onPick(value)}>{children}</button>;
}

function Controls({ control, view, setView }) {
  const state = useControl(control);
  const set = patch => control.set(patch);
  return <aside className="harness-controls" aria-label="Preview controls" data-testid="harness-controls">
    <p className="harness-tag">Dev preview · invented demo data · not shipped</p>
    <Row label="Form">
      <Pick value="pet" current={state.form} testId="ctl-form-pet" onPick={() => set({ form: 'pet', species: state.species || 'pebble-otter', youngerSelf: null, name: state.name || 'Pip' })}>Pet</Pick>
      <Pick value="younger-self" current={state.form} testId="ctl-form-younger" onPick={() => control.youngerSelf()}>Younger self</Pick>
      <button type="button" className="button" data-testid="ctl-first-run" onClick={() => control.firstRun()}>First run chooser</button>
    </Row>
    <label className="harness-row harness-select">Species
      <select value={state.species || ''} data-testid="ctl-species" onChange={event => set({ form: 'pet', youngerSelf: null, species: event.target.value })}>
        {!state.species && <option value="">(none)</option>}
        {SPECIES_CARDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    <Row label="Palette">{PALETTES.map(id => <Pick key={id} value={id} current={state.palette} testId={'ctl-palette-' + id} onPick={palette => set({ palette })}>{id}</Pick>)}</Row>
    <Row label="Mood">
      <Pick value="" current={view.mood} testId="ctl-mood-auto" onPick={() => setView({ ...view, mood: '' })}>auto</Pick>
      {MOODS.map(id => <Pick key={id} value={id} current={view.mood} testId={'ctl-mood-' + id} onPick={mood => setView({ ...view, mood })}>{id}</Pick>)}
    </Row>
    <Row label="State">
      <Pick value testId="ctl-asleep" current={state.asleep} onPick={() => set({ asleep: !state.asleep })}>Asleep</Pick>
      <Pick value testId="ctl-fold" current={state.quiet} onPick={() => set({ quiet: !state.quiet })}>Folded (quiet)</Pick>
      <Pick value testId="ctl-fail-save" current={control.failNext} onPick={() => control.setFailNext(!control.failNext)}>Fail next save</Pick>
    </Row>
    <Row label="Growth marks">
      {[0, 3, 5].map(count => <Pick key={count} value={count} current={state.growth.length} testId={'ctl-growth-' + count} onPick={value => control.growth(value)}>{count === 5 ? '5 growth marks' : count}</Pick>)}
    </Row>
    <Row label="Saved data">
      <button type="button" className="button" data-testid="ctl-old-pet" onClick={() => { control.oldPet(); setView({ ...view, editor: view.editor + 1 }); }}>Load old saved companion</button>
      <button type="button" className="button" data-testid="ctl-old-younger" onClick={() => { control.oldYounger(); setView({ ...view, editor: view.editor + 1 }); }}>Load old younger self</button>
      <button type="button" className="button" data-testid="ctl-reset" onClick={() => { control.reset(); setView({ ...view, editor: view.editor + 1, dock: view.dock + 1 }); }}>Reset demo</button>
    </Row>
    <Row label="View">
      <Pick value testId="ctl-reduce-motion" current={view.reduce} onPick={() => setView({ ...view, reduce: !view.reduce })}>App reduce motion</Pick>
      <Pick value testId="ctl-gallery" current={view.gallery} onPick={() => setView({ ...view, gallery: !view.gallery })}>Gallery</Pick>
      <button type="button" className="button" data-testid="ctl-remount-dock" onClick={() => setView({ ...view, dock: view.dock + 1 })}>Re-open dock</button>
    </Row>
    <label className="harness-row harness-select">Language
      <select value={view.language} data-testid="ctl-language" onChange={event => setView({ ...view, language: event.target.value })}>
        <option value="en">English</option><option value="hi">हिन्दी</option><option value="or">ଓଡ଼ିଆ</option>
      </select>
    </label>
  </aside>;
}

function Gallery({ mood }) {
  return <section className="harness-gallery" aria-label="Gallery" data-testid="harness-gallery">
    <h2>All species and palettes</h2>
    <div className="harness-grid">
      {SPECIES.flatMap(species => PALETTES.map(palette => <figure key={species + palette} data-testid={`gallery-${species}-${palette}`}>
        <CompanionScene className="harness-tile"><CompanionFigure species={species} palette={palette} mood={mood || 'calm'} label={species + ' ' + palette}/></CompanionScene>
        <figcaption>{species} · {palette}</figcaption>
      </figure>))}
    </div>
    <h2>Younger self: hair and outfits</h2>
    <div className="harness-grid">
      {HAIR.map((hair, index) => <figure key={hair} data-testid={'gallery-hair-' + hair}>
        <CompanionScene className="harness-tile"><CompanionFigure youngerSelf={{ ...DEMO_YOUNGER, hair, outfit: OUTFITS[index % OUTFITS.length], age: 6 + index, glasses: index % 2 === 0, item: ['book', 'kite', 'pencil'][index % 3] }} mood={mood || 'calm'} label={hair}/></CompanionScene>
        <figcaption>{hair} · {OUTFITS[index % OUTFITS.length]} · age {6 + index}</figcaption>
      </figure>)}
    </div>
    <h2>Moods</h2>
    <div className="harness-grid">
      {MOODS.map(item => <figure key={item} data-testid={'gallery-mood-' + item}>
        <CompanionScene className="harness-tile"><CompanionFigure species="shore-duckling" mood={item} label={item}/></CompanionScene>
        <figcaption>{item}</figcaption>
      </figure>)}
    </div>
  </section>;
}

export default function PreviewApp({ control }) {
  const [status] = useCompanionStatus();
  const [view, setView] = useState({ mood: '', reduce: false, gallery: false, editor: 0, dock: 0, language: 'en' });
  const [saved, setSaved] = useState('');
  const chosen = status && (status.form === 'pet' || status.form === 'younger-self');
  return <div className={'desktop companion-harness' + (view.reduce ? ' reduce-motion' : '')} data-testid="companion-harness">
    <Controls control={control} view={view} setView={setView}/>
    <main className="harness-main">
      <h1>Companion preview</h1>
      <p className="harness-note">Browser harness for the phase-1 design pass. It uses an in-memory fake bridge, so nothing is saved to disk.</p>
      {view.gallery && <Gallery mood={view.mood}/>}
      {chosen && <section className="harness-editor" aria-label="Change companion" data-testid="harness-editor">
        <CompanionEditor key={view.editor + view.language} language={view.language} initial={status} layout="page"
          onDone={() => { setSaved('Saved to the fake bridge.'); setView(value => ({ ...value, editor: value.editor + 1 })); }}/>
        {saved && <p role="status" className="harness-note" data-testid="harness-saved">{saved}</p>}
      </section>}
    </main>
    <CompanionDock key={view.dock + view.language} language={view.language} previewMood={view.mood || undefined} defaultOpen onOpenSettings={() => {}}/>
  </div>;
}
