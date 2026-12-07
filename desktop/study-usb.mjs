import { execFile } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createStaticServer, listen } from '../server/index.mjs';

const exec = promisify(execFile);
const tether = /RNDIS|Remote NDIS|Apple Mobile Device Ethernet|USB.*(?:NCM|tether)|Mobile.*Ethernet/i;
const privateAddress = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
const numbers = value => String(value).split('.').map(Number);

function network(value) {
  const octets = numbers(value);
  return octets.length === 4 && octets.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
    ? octets.reduce((ip, octet) => (ip << 8) | octet, 0) : null;
}

export function sharesStudySubnet(peer, address, netmask) {
  const a = network(peer);
  const b = network(address);
  const mask = network(netmask);
  return a !== null && b !== null && mask !== null && mask !== 0 && a !== b && (a & mask) === (b & mask);
}

export async function listUsbLinks() {
  if (process.platform !== 'win32') return [];
  // This is a fixed local interface query, never a companion-supplied command.
  const shell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    const { stdout } = await exec(shell, ['-NoProfile', '-NonInteractive', '-Command',
      'Get-NetAdapter | Where-Object Status -eq Up | Select-Object Name,InterfaceDescription | ConvertTo-Json -Compress'],
    { windowsHide: true, timeout: 5000, maxBuffer: 128 * 1024 });
    const parsed = JSON.parse(stdout || '[]');
    const net = networkInterfaces();
    return [parsed].flat().filter(row => row?.Name && tether.test(row.InterfaceDescription || ''))
      .flatMap(row => (net[row.Name] || []).filter(entry => entry.family === 'IPv4' && !entry.internal &&
        privateAddress.test(entry.address)).map(entry => ({
        name: row.Name, address: entry.address, netmask: entry.netmask,
      })));
  } catch { return []; }
}

export function createStudyUsb({ dist, pairingMiddleware, links = listUsbLinks }) {
  let running = null;
  const stillPresent = link => (networkInterfaces()[link.name] || []).some(entry =>
    entry.address === link.address && entry.netmask === link.netmask);
  let serial = Promise.resolve();
  let generation = 0;
  function stop() {
    if (!running) return;
    clearInterval(running.watch);
    running.server.close();
    running.server.closeAllConnections();
    pairingMiddleware.closeCableSessions(running.base);
    running = null;
  }
  return {
    base: () => running?.base ?? null,
    close() { generation++; stop(); },
    async status() {
      const available = await links();
      return { base: running?.base ?? null, links: available };
    },
    change(address) {
      const attempt = ++generation;
      const task = serial.then(async () => {
        if (attempt !== generation) return { ok: false, message: 'USB request cancelled.' };
        stop();
        if (address === null) return { ok: true, message: 'USB companion link stopped.' };
        const link = (await links()).find(item => item.address === address);
        if (attempt !== generation) return { ok: false, message: 'USB request cancelled.' };
        if (!link || !stillPresent(link)) return { ok: false, message: 'Connect the tethered phone before starting the USB link.' };
        const server = createStaticServer({
          dist, pairingMiddleware, companionOnly: true,
          acceptConnection: socket => socket.localAddress === link.address && stillPresent(link) &&
            sharesStudySubnet(socket.remoteAddress, link.address, link.netmask),
        });
        const port = await listen(server, { host: link.address, port: 0 });
        if (attempt !== generation) {
          server.close();
          server.closeAllConnections();
          return { ok: false, message: 'USB request cancelled.' };
        }
        const base = `http://${link.address}:${port}`;
        const watch = setInterval(() => { if (!stillPresent(link)) stop(); }, 2000);
        watch.unref();
        running = { server, base, watch };
        return { ok: true, message: 'USB companion link ready. Create a new pairing code.', base };
      });
      serial = task.catch(() => {});
      return task.catch(() => ({ ok: false, message: 'The USB companion link could not be opened.' }));
    },
  };
}
