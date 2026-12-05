import { createPairingMiddleware } from './pairing.mjs';

function addPairing(server, config) {
  const host = config.host;
  const lan = host === true || typeof host === 'string' &&
    !['localhost', '127.0.0.1', '::1'].includes(host);
  const middleware = createPairingMiddleware({ lan });
  server.middlewares.use((request, response, next) => {
    void middleware(request, response, next).catch(() => {
      if (response.headersSent) return response.destroy();
      response.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ error: 'server_failure' }));
    });
  });
}

export function pairingPlugin() {
  return {
    name: 'stillvoice-pairing',
    configureServer(server) {
      addPairing(server, server.config.server);
    },
    configurePreviewServer(server) {
      addPairing(server, server.config.preview);
    },
  };
}
