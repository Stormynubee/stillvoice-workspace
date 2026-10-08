import { useState } from 'react';
import { MAX_SHORTCUT_TEXT, MAX_TYPING_SHORTCUTS, typingShortcut } from '../core/accessible-typing.mjs';

export default function TypingShortcuts({ shortcuts, onSave }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [code, setCode] = useState('');
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');

  function select(item) {
    setEditing(item?.code ?? null);
    setCode(item?.code ?? '');
    setText(item?.text ?? '');
    setMessage('');
  }

  function save(event) {
    event.preventDefault();
    const item = typingShortcut(code, text);
    if (!item) {
      setMessage('Enter an abbreviation of up to 20 letters or digits and a phrase to insert.');
      return;
    }
    if (shortcuts.some(shortcut => shortcut.code === item.code && shortcut.code !== editing)) {
      setMessage('That abbreviation is already saved. Choose it below to edit it.');
      return;
    }
    if (!editing && shortcuts.length >= MAX_TYPING_SHORTCUTS) {
      setMessage('Remove a shortcut to make space for a new one.');
      return;
    }
    onSave(editing ? shortcuts.map(shortcut => shortcut.code === editing ? item : shortcut) : [...shortcuts, item]);
    select(null);
    setMessage('Shortcut saved.');
  }

  function remove() {
    onSave(shortcuts.filter(item => item.code !== editing));
    select(null);
    setMessage('Shortcut removed.');
  }

  return <div className="typing-shortcuts">
    <button type="button" className="button" data-gesture aria-expanded={open} onClick={() => setOpen(!open)}>
      Typing shortcuts
    </button>
    {open && <section aria-label="Saved typing shortcuts" className="shortcut-form">
      <form className="inside-form" onSubmit={save}>
        <label>Abbreviation <input value={code} maxLength={40} spellCheck={false}
          onChange={event => setCode(event.target.value)} /></label>
        <label>Expansion <textarea value={text} maxLength={MAX_SHORTCUT_TEXT} rows={2}
          onChange={event => setText(event.target.value)} /></label>
        <div className="actions">
          <button type="submit" className="button primary" data-gesture>Save shortcut</button>
          {editing && <>
            <button type="button" className="button" data-gesture onClick={() => select(null)}>Cancel edit</button>
            <button type="button" className="button" data-gesture data-gesture-dwell="editing" onClick={remove}>Remove shortcut</button>
          </>}
        </div>
      </form>
      {message && <p role="status" className="soft">{message}</p>}
      {shortcuts.length > 0 && <div className="actions" role="group" aria-label="Edit a shortcut">
        {shortcuts.map(item => <button key={item.code} type="button" className="button" data-gesture
          aria-label={'Edit shortcut ' + item.code} onClick={() => select(item)}>{item.code}</button>)}
      </div>}
    </section>}
  </div>;
}
