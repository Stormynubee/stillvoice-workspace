import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { pairingPlugin } from './server/vite-pairing.mjs';

export default defineConfig({
  plugins: [react(), pairingPlugin()],
  build: { target: 'chrome131', rollupOptions: { input: { workspace: 'index.html', overlay: 'overlay.html', attendance: 'attendance-kiosk.html' } } },
  server: { strictPort: true },
});
