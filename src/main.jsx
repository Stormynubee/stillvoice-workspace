import { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { PhoneMode } from './connect/index.jsx';
import PhoneCompanion from './companion/phone/PhoneCompanion.jsx';
import { activeRecovery, requestedRecovery } from './core/profile-scope.mjs';
import { PaperInk } from './PaperIcons.jsx';
import './styles.css';
import './paper.css';

export function mount(onReady, mood) {
  function Workspace() {
    useLayoutEffect(onReady, []);
    if (requestedRecovery !== null && !activeRecovery && location.pathname === '/') {
      return <main className="app-page"><h1>Recovery profile unavailable</h1>
        <p>Import the backup again from Settings to recover this profile.</p>
        <a className="button" href="/">Open original workspace</a>
      </main>;
    }
    const path = location.pathname.replace(/\/$/, '');
    return path === '/phone' ? <PhoneMode/> : path === '/phone/companion' ? <PhoneCompanion/> : <><PaperInk/><App mood={mood}/></>;
  }
  createRoot(document.getElementById('root')).render(<Workspace/>);
}
