import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { pairingPlugin } from './server/vite-pairing.mjs';

const previewHosts = (process.env.STILLVOICE_PREVIEW_HOSTS || '').split(',').map(host => host.trim()).filter(Boolean);

export default defineConfig({
  plugins: [react(), pairingPlugin()],
  build: { target: 'chrome131', rollupOptions: { input: { workspace: 'index.html', overlay: 'overlay.html', attendance: 'attendance-kiosk.html' } } },
  server: { strictPort: true, ...(previewHosts.length ? { allowedHosts: previewHosts } : {}) },
});
