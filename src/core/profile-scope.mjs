const prefix = 'stillvoice.recovery.complete.';
const idPattern = /^[a-f0-9]{64}$/;
export const workspaceKey = id => 'stillvoice.workspace.v1' + (id ? '.recovery.' + id : '');
export const recordsDatabase = id => 'stillvoice-local-files' + (id ? '-recovery-' + id : '');
export const recoveryMarker = id => prefix + id;
export const isRecoveryId = id => typeof id === 'string' && idPattern.test(id);

export function recoveryProfile(id, storage = globalThis.localStorage) {
  if (!isRecoveryId(id)) return null;
  try {
    const receipt = JSON.parse(storage.getItem(recoveryMarker(id)));
    return receipt?.id === id && typeof receipt.label === 'string' && storage.getItem(workspaceKey(id)) ? receipt : null;
  } catch {
    return null;
  }
}

export const requestedRecovery = new URLSearchParams(globalThis.location?.search).get('recovery');
export const activeRecovery = recoveryProfile(requestedRecovery);

export function recoveryProfiles() {
  try {
    const storage = globalThis.localStorage;
    const receipts = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const receipt = recoveryProfile(key.slice(prefix.length), storage);
      if (receipt) receipts.push(receipt);
    }
    return receipts.sort((a, b) => b.completedAt - a.completedAt);
  } catch {
    return [];
  }
}

export function profileAddress(id) {
  return id ? '/?recovery=' + encodeURIComponent(id) : '/';
}
