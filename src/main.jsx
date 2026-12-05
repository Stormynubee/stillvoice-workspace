import { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { PhoneMode } from './connect/index.jsx';
import './styles.css';

export function mount(onReady, mood) {
  function Workspace() {
    useLayoutEffect(onReady, []);
    return location.pathname.replace(/\/$/, '') === '/phone' ? <PhoneMode/> : <App mood={mood}/>;
  }
  createRoot(document.getElementById('root')).render(<Workspace/>);
}
