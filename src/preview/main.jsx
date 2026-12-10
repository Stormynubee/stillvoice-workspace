import { createRoot } from 'react-dom/client';
import { installFakeBridge } from './fakeBridge.js';
import PreviewApp from './PreviewApp.jsx';
import '../styles.css';
import './preview.css';

const control = installFakeBridge();
createRoot(document.getElementById('root')).render(<PreviewApp control={control}/>);
