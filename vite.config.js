import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { pairingPlugin } from './server/vite-pairing.mjs';

export default defineConfig({
  plugins: [react(), pairingPlugin()],
  build: { target: 'chrome131' },
  server: { strictPort: true },
});
