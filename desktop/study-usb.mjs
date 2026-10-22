import { execFile } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createStaticServer, listen } from '../server/index.mjs';

const exec = promisify(execFile);
const tether = /RNDIS|Remote NDIS|Apple Mobile Device Ethernet|USB.*(?:NCM|tether)|Mobile.*Ethernet/i;
const privateAddress = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
const numbers = value => String(value).split('.').map(Number);
// A descriptive name is not proof of USB. Walk the present PnP ancestry,
// then read IPv4 addresses using the adapter's actual Windows interface index.
const scanTetherLinks = String.raw`
function Find-UsbDevice($instance) {
  for ($depth = 0; $instance -and $depth -lt 8; $depth++) {
    if ($instance -match '^USB\\VID_[0-9A-F]{4}&PID_[0-9A-F]{4}') {
      return Get-PnpDevice -PresentOnly -InstanceId $instance -ErrorAction SilentlyContinue
    }
    $instance = (Get-PnpDeviceProperty -InstanceId $instance -KeyName 'DEVPKEY_Device_Parent' -ErrorAction SilentlyContinue).Data
  }
}
$results = @(Get-NetAdapter | Where-Object {
  $_.Status -eq 'Up' -and $_.InterfaceDescription -match 'RNDIS|Remote NDIS|Apple Mobile Device Ethernet|USB.*(?:NCM|tether)|Mobile.*Ethernet'
} | ForEach-Object {
  $adapter = $_
  $usb = Find-UsbDevice $adapter.PnPDeviceID
  if ($usb) {
    $ip = Get-NetIPInterface -InterfaceIndex $adapter.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
    if ($ip.WeakHostReceive -eq 'Disabled' -and $ip.WeakHostSend -eq 'Disabled') {
      Get-NetIPAddress -InterfaceIndex $adapter.InterfaceIndex -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue |
        ForEach-Object { [pscustomobject]@{ Name = $adapter.Name; Description = $adapter.InterfaceDescription; Address = $_.IPAddress; Prefix = $_.PrefixLength } }
    }
  }
})
ConvertTo-Json -InputObject $results -Compress
`;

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

export function matchStudyUsbLinks(rows, interfaces) {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    if (!row?.Name || !tether.test(row.Description || '') || !privateAddress.test(row.Address) ||
      !Number.isInteger(row.Prefix) || row.Prefix < 1 || row.Prefix > 31) return [];
    const mask = -1 << (32 - row.Prefix);
    return (interfaces[row.Name] || []).filter(entry =>
      entry.family === 'IPv4' && !entry.internal && entry.address === row.Address && network(entry.netmask) === mask
    ).map(({ address, netmask, mac }) => ({ name: row.Name, address, netmask, mac }));
  });
}

export async function listUsbLinks() {
  if (process.platform !== 'win32') return [];
  // This is a fixed local interface query, never a companion-supplied command.
  const shell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    const { stdout } = await exec(shell, ['-NoProfile', '-NonInteractive', '-Command', scanTetherLinks],
      { windowsHide: true, timeout: 8000, maxBuffer: 128 * 1024 });
    return matchStudyUsbLinks(JSON.parse(stdout || '[]'), networkInterfaces());
  } catch { return []; }
}

export function createStudyUsb({ dist, pairingMiddleware, links = listUsbLinks }) {
  let running = null;
  const stillPresent = link => (networkInterfaces()[link.name] || []).some(entry =>
    entry.address === link.address && entry.netmask === link.netmask && entry.mac === link.mac);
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
      return { base: running?.base ?? null, links: available.map(({ name, address }) => ({ name, address })) };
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
